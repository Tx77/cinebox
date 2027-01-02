import type {
  HomeArchaeologySection,
  HomeHeroItem,
  HomeHeroSlotKey,
  HomePayload,
  HomeTrailerItem,
  MediaCard,
  TonightPickItem,
} from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { hydrateMediaCards, mediaSelectWithUser, safeUserId, type RawMediaRow } from '../db/mapper.js';
import {
  fetchTonightCredits,
  fnv1a01,
  formatRealReason,
  pickTonightInitialCandidate,
  resolveCuratedDay,
} from './tonight-picker.js';
import { queryTop10Boards } from './top-rated.js';
import { buildAwardsShowcase } from './awards-showcase.js';

interface LiteCuratorRow {
  id: number;
  media_type: 'movie' | 'tv';
  release_year: number | null;
  release_date: string | null;
  original_language: string | null;
  origin_country: string | null;
  effective_rating: number;
  vote_count: number;
  popularity: number;
  backdrop_path: string | null;
  created_at: string;
  source_tag: string | null;
  is_hero_candidate: number;
  user_status: string | null;
  is_fresh_7d: number;
  is_fresh_3d: number;
  primary_genre: string | null;
}

interface HeroSlotChoice {
  row: LiteCuratorRow;
  slotKey: HomeHeroSlotKey;
  kickerZh: string;
  kickerEn: string;
  reasonZh: string;
  reasonEn: string;
}

interface TrailerCandidate {
  id: number;
  media_type: 'movie' | 'tv';
  original_language: string | null;
  effective_rating: number;
  popularity: number;
  youtube_key: string;
  video_title: string;
  video_type: string | null;
  video_language: string | null;
}

interface ArchaeologyThemeDef {
  themeKey: string;
  titleZh: string;
  titleEn: string;
  whereSql: string;
  params: (string | number)[];
  catalogUrl: string | null;
}

function liteSelect(userId: number | null | undefined): { sql: string; notSkipped: string } {
  const uid = safeUserId(userId);
  if (uid < 0) {
    return {
      sql: `
  SELECT
    m.id,
    m.media_type,
    m.release_year,
    m.release_date,
    m.original_language,
    m.origin_country,
    m.effective_rating,
    m.vote_count,
    m.popularity,
    m.backdrop_path,
    m.created_at,
    m.source_tag,
    m.is_hero_candidate,
    NULL AS user_status,
    CASE WHEN m.created_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END AS is_fresh_7d,
    CASE WHEN m.created_at >= datetime('now', '-3 days') THEN 1 ELSE 0 END AS is_fresh_3d,
    (SELECT mg.genre_key FROM media_genres mg WHERE mg.media_id = m.id LIMIT 1) AS primary_genre
  FROM media_items m
`,
      notSkipped: '1=1',
    };
  }
  return {
    sql: `
  SELECT
    m.id,
    m.media_type,
    m.release_year,
    m.release_date,
    m.original_language,
    m.origin_country,
    m.effective_rating,
    m.vote_count,
    m.popularity,
    m.backdrop_path,
    m.created_at,
    m.source_tag,
    m.is_hero_candidate,
    u.status AS user_status,
    CASE WHEN m.created_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END AS is_fresh_7d,
    CASE WHEN m.created_at >= datetime('now', '-3 days') THEN 1 ELSE 0 END AS is_fresh_3d,
    (SELECT mg.genre_key FROM media_genres mg WHERE mg.media_id = m.id LIMIT 1) AS primary_genre
  FROM media_items m
  LEFT JOIN userdata.user_states u
    ON u.user_id = ${uid} AND u.tmdb_id = m.tmdb_id AND u.media_type = m.media_type
`,
    notSkipped: `(u.status IS NULL OR u.status != 'skipped')`,
  };
}

export function sanitizeSeed(rawSeed: string | undefined, fallbackDay: string): { seed: string; isCustomSeed: boolean } {
  if (!rawSeed) return { seed: fallbackDay, isCustomSeed: false };
  const cleaned = rawSeed.trim().replace(/[\u0000-\u001f]/g, '').slice(0, 32);
  if (!cleaned || cleaned === fallbackDay) {
    return { seed: fallbackDay, isCustomSeed: false };
  }
  return { seed: cleaned, isCustomSeed: true };
}

function normRating(rating: number): number {
  return Math.max(0, Math.min(1, rating / 10));
}

function normPop(popularity: number, maxPop: number): number {
  if (maxPop <= 0 || popularity <= 0) return 0;
  return Math.max(0, Math.min(1, Math.log1p(popularity) / Math.log1p(maxPop)));
}

/**
 * Soft deduplication with automatic backfill:
 * - Deduplicates within the input list (keeping highest score per id)
 * - Prioritizes items not yet in usedIds
 * - Backfills from already-used items if fewer than `limit` fresh candidates exist
 * - Marks all returned ids as used in usedIds
 */
function pickWithSoftDedup<T extends { id: number }>(
  scored: { item: T; score: number }[],
  limit: number,
  usedIds: Set<number>
): T[] {
  if (limit <= 0 || scored.length === 0) return [];

  const bestById = new Map<number, { item: T; score: number }>();
  for (const entry of scored) {
    const prev = bestById.get(entry.item.id);
    if (!prev || entry.score > prev.score) {
      bestById.set(entry.item.id, entry);
    }
  }

  const fresh: { item: T; score: number }[] = [];
  const reused: { item: T; score: number }[] = [];
  for (const entry of bestById.values()) {
    if (usedIds.has(entry.item.id)) reused.push(entry);
    else fresh.push(entry);
  }

  const cmp = (a: { item: T; score: number }, b: { item: T; score: number }) =>
    b.score - a.score || a.item.id - b.item.id;
  fresh.sort(cmp);
  reused.sort(cmp);

  const selected = fresh.slice(0, limit);
  if (selected.length < limit) {
    selected.push(...reused.slice(0, limit - selected.length));
  }

  const out = selected.map((s) => s.item);
  for (const item of out) usedIds.add(item.id);
  return out;
}

function queryHeroSeatCandidates(
  db: CineboxDb,
  whereSql: string,
  params: (string | number)[],
  excludeIds: Set<number>,
  limit = 60,
  userId?: number | null
): LiteCuratorRow[] {
  const ls = liteSelect(userId);
  const rows = db
    .prepare(
      `${ls.sql}
       WHERE m.backdrop_path IS NOT NULL
         AND ${ls.notSkipped}
         AND (${whereSql})
       ORDER BY m.is_hero_candidate DESC, m.effective_rating DESC, m.popularity DESC
       LIMIT ?`
    )
    .all(...params, limit) as unknown as LiteCuratorRow[];
  return rows.filter((r) => !excludeIds.has(r.id));
}

function pickBestHeroRow(
  tiers: (() => LiteCuratorRow[])[],
  opts: {
    curatedDay: string;
    seed: string;
    slotKey: HomeHeroSlotKey;
    scoreBoost?: (row: LiteCuratorRow) => number;
  }
): LiteCuratorRow | null {
  for (const loadTier of tiers) {
    const raw = loadTier();
    if (raw.length === 0) continue;

    // Prefer unwatched items within the tier before relaxing to watched
    const unwatched = raw.filter((r) => r.user_status !== 'watched');
    const pool = unwatched.length > 0 ? unwatched : raw;
    const maxPop = pool.reduce((m, r) => Math.max(m, r.popularity), 1);

    let best = pool[0];
    let bestScore = -Infinity;
    for (const row of pool) {
      const quality = 0.35 * normRating(row.effective_rating) + 0.25 * normPop(row.popularity, maxPop);
      const boost = opts.scoreBoost ? opts.scoreBoost(row) : 0;
      const jitter = fnv1a01(`${opts.curatedDay}:${opts.seed}:hero:${opts.slotKey}:${row.id}`);
      const score = quality + boost + jitter;
      if (score > bestScore || (score === bestScore && row.id < best.id)) {
        best = row;
        bestScore = score;
      }
    }
    return best;
  }
  return null;
}

function buildArchaeologyThemes(currentMonth: string): ArchaeologyThemeDef[] {
  return [
    {
      themeKey: '1990s',
      titleZh: '90 年代胶片记忆',
      titleEn: '1990s Cinema',
      whereSql: 'm.release_year BETWEEN 1990 AND 1999',
      params: [],
      catalogUrl: '/catalog?yearStop=1990s&sort=rating',
    },
    {
      themeKey: 'pre1990',
      titleZh: '80 年代及更早影史瑰宝',
      titleEn: 'Before 1990',
      whereSql: 'm.release_year <= 1989',
      params: [],
      catalogUrl: '/catalog?yearStop=pre1990&sort=rating',
    },
    {
      themeKey: '2000s',
      titleZh: '2000 年代黄金时代',
      titleEn: '2000s Classics',
      whereSql: 'm.release_year BETWEEN 2000 AND 2009',
      params: [],
      catalogUrl: '/catalog?yearStop=2000s&sort=rating',
    },
    {
      themeKey: 'chinese_classics',
      titleZh: '华语往日佳作',
      titleEn: 'Chinese Classics',
      whereSql: "m.release_year <= 2023 AND m.origin_country IN ('CN','HK','TW')",
      params: [],
      catalogUrl: '/catalog?section=archaeology&region=chinese&sort=rating',
    },
    {
      themeKey: 'jp_classics',
      titleZh: '日本经典光影',
      titleEn: 'Japanese Archive',
      whereSql: "m.release_year <= 2023 AND m.origin_country = 'JP'",
      params: [],
      catalogUrl: '/catalog?section=archaeology&region=jp&sort=rating',
    },
    {
      themeKey: 'kr_classics',
      titleZh: '韩国往日高分',
      titleEn: 'Korean Archive',
      whereSql: "m.release_year <= 2023 AND m.origin_country = 'KR'",
      params: [],
      catalogUrl: '/catalog?section=archaeology&region=kr&sort=rating',
    },
    {
      themeKey: 'hidden_gems',
      titleZh: '高分冷门遗珠',
      titleEn: 'Hidden Gems',
      whereSql: 'm.release_year <= 2023 AND m.effective_rating >= 7.8 AND m.vote_count BETWEEN 50 AND 1500',
      params: [],
      catalogUrl: '/catalog?section=archaeology&minRating=7.8&sort=rating',
    },
    {
      themeKey: 'same_month',
      titleZh: '历史上的本月上映',
      titleEn: 'Released This Month',
      whereSql: "m.release_year <= 2023 AND m.release_date IS NOT NULL AND strftime('%m', m.release_date) = ?",
      params: [currentMonth],
      catalogUrl: null,
    },
  ];
}

const CLASSIC_ARCHIVE_FALLBACK: ArchaeologyThemeDef = {
  themeKey: 'classic_archive',
  titleZh: '经典回顾 · 影史拾遗',
  titleEn: 'Classic Archive',
  whereSql: '(m.release_year IS NULL OR m.release_year <= 2023)',
  params: [],
  catalogUrl: '/catalog?section=archaeology&sort=rating',
};

function buildArchaeologySubtitle(
  totalCandidates: number,
  picked: LiteCuratorRow[]
): { zh: string; en: string } {
  if (picked.length === 0) {
    return { zh: '暂无经典馆藏', en: 'No archive titles yet' };
  }
  const years = picked.map((r) => r.release_year).filter((y): y is number => y != null && y > 0);
  const ratings = picked.map((r) => r.effective_rating).filter((r) => r > 0);

  const partsZh: string[] = [];
  const partsEn: string[] = [];

  if (years.length > 0) {
    const minY = Math.min(...years);
    const maxY = Math.max(...years);
    if (minY === maxY) {
      partsZh.push(`${minY}`);
      partsEn.push(`${minY}`);
    } else {
      partsZh.push(`${minY}–${maxY}`);
      partsEn.push(`${minY}–${maxY}`);
    }
  }

  partsZh.push(`馆藏 ${totalCandidates} 部`);
  partsEn.push(`${totalCandidates} titles`);

  if (ratings.length > 0) {
    const avg = ratings.reduce((sum, v) => sum + v, 0) / ratings.length;
    partsZh.push(`精选均分 ${avg.toFixed(1)}`);
    partsEn.push(`Avg ${avg.toFixed(1)}`);
  }

  return { zh: partsZh.join(' · '), en: partsEn.join(' · ') };
}

/**
 * 3-stage deterministic Home curation engine (zero SQLite ORDER BY RANDOM()).
 */
export function curateHomePayload(
  db: CineboxDb,
  opts: { rawDay?: string; rawSeed?: string; readOnly?: boolean; userId?: number | null } = {}
): HomePayload {
  const curatedDay = resolveCuratedDay(opts.rawDay);
  const { seed, isCustomSeed } = sanitizeSeed(opts.rawSeed, curatedDay);
  const uid = safeUserId(opts.userId);
  const userId = uid > 0 ? uid : null;
  const ls = liteSelect(userId);
  const userJoinSql =
    uid > 0
      ? `LEFT JOIN userdata.user_states u ON u.user_id = ${uid} AND u.tmdb_id = m.tmdb_id AND u.media_type = m.media_type`
      : '';
  const currentYear = Number(curatedDay.slice(0, 4));
  const currentMonth = curatedDay.slice(5, 7);

  // Stats + cold-start guard inputs (single lightweight query)
  const statRow = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN tmdb_id BETWEEN 910001 AND 910099 THEN 1 ELSE 0 END) AS demo_cnt,
         SUM(CASE WHEN created_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END) AS recent_7d
       FROM media_items`
    )
    .get() as { total: number; demo_cnt: number | null; recent_7d: number | null };

  const watchlistRow = userId
    ? (db
        .prepare(`SELECT COUNT(*) AS cnt FROM userdata.user_states WHERE user_id = ? AND status = 'watchlist'`)
        .get(userId) as { cnt: number })
    : { cnt: 0 };

  const totalItems = Number(statRow.total || 0);
  const demoItems = Number(statRow.demo_cnt || 0);
  const recent7dCount = Number(statRow.recent_7d || 0);
  const watchlistCount = Number(watchlistRow.cnt || 0);
  const allowFreshArrival = totalItems > 0 && recent7dCount > 0 && recent7dCount < totalItems * 0.5;

  const usedIds = new Set<number>();

  // --- Stage 1 & 2: Hero (5 curated seats, no duplicates within Hero) ---
  const heroIds = new Set<number>();
  const heroChoices: HeroSlotChoice[] = [];

  const pushHero = (
    slotKey: HomeHeroSlotKey,
    kickerZh: string,
    kickerEn: string,
    row: LiteCuratorRow | null,
    optsReason?: { isFresh7d?: boolean }
  ) => {
    if (!row || heroIds.has(row.id)) return;
    heroIds.add(row.id);
    usedIds.add(row.id);
    const reason = formatRealReason({
      releaseYear: row.release_year,
      releaseDate: row.release_date,
      effectiveRating: row.effective_rating,
      originCountry: row.origin_country,
      mediaType: row.media_type,
      primaryGenreKey: row.primary_genre,
      currentMonth,
      isFresh7d: Boolean(optsReason?.isFresh7d),
    });
    heroChoices.push({
      row,
      slotKey,
      kickerZh,
      kickerEn,
      reasonZh: reason.zh,
      reasonEn: reason.en,
    });
  };

  if (totalItems > 0) {
    // Seat 1: Today's Feature
    const seat1 = pickBestHeroRow(
      [
        () =>
          queryHeroSeatCandidates(
            db,
            "m.media_type = 'movie' AND m.release_year >= ? AND m.effective_rating >= 6.8",
            [currentYear - 2],
            heroIds
          ),
        () =>
          queryHeroSeatCandidates(
            db,
            "m.media_type = 'movie' AND m.release_year >= ?",
            [currentYear - 2],
            heroIds
          ),
        () => queryHeroSeatCandidates(db, "m.media_type = 'movie'", [], heroIds),
        () => queryHeroSeatCandidates(db, '1=1', [], heroIds),
      ],
      { curatedDay, seed, slotKey: 'today_feature' }
    );
    pushHero('today_feature', '当日主推', "TODAY'S FEATURE", seat1);

    // Seat 2: Series Spotlight
    const seat2 = pickBestHeroRow(
      [
        () =>
          queryHeroSeatCandidates(
            db,
            "m.media_type = 'tv' AND m.release_year >= ? AND m.effective_rating >= 7.2",
            [currentYear - 3],
            heroIds
          ),
        () => queryHeroSeatCandidates(db, "m.media_type = 'tv'", [], heroIds),
        () => queryHeroSeatCandidates(db, 'm.effective_rating >= 7.5', [], heroIds),
        () => queryHeroSeatCandidates(db, '1=1', [], heroIds),
      ],
      { curatedDay, seed, slotKey: 'series_spotlight' }
    );
    pushHero('series_spotlight', '口碑剧集', 'SERIES SPOTLIGHT', seat2);

    // Seat 3: Archive Rescreen
    const seat3 = pickBestHeroRow(
      [
        () =>
          queryHeroSeatCandidates(
            db,
            'm.release_year <= 2021 AND m.effective_rating >= 8.0',
            [],
            heroIds
          ),
        () =>
          queryHeroSeatCandidates(
            db,
            'm.release_year <= 2023 AND m.effective_rating >= 7.5',
            [],
            heroIds
          ),
        () => queryHeroSeatCandidates(db, '1=1', [], heroIds),
      ],
      { curatedDay, seed, slotKey: 'archive_rescreen' }
    );
    pushHero('archive_rescreen', '影史重映', 'ARCHIVE RESCREEN', seat3);

    // Seat 4: World Cinema
    const seat4 = pickBestHeroRow(
      [
        () =>
          queryHeroSeatCandidates(
            db,
            "m.original_language IS NOT NULL AND m.original_language != 'en' AND m.effective_rating >= 7.6",
            [],
            heroIds
          ),
        () =>
          queryHeroSeatCandidates(
            db,
            "m.original_language IS NOT NULL AND m.original_language != 'en'",
            [],
            heroIds
          ),
        () => queryHeroSeatCandidates(db, '1=1', [], heroIds),
      ],
      { curatedDay, seed, slotKey: 'world_cinema' }
    );
    pushHero('world_cinema', '世界电影', 'WORLD CINEMA', seat4);

    // Seat 5: Fresh Arrival (cold-start guarded) -> Watchlist Radar -> Editor's Pick
    let seat5Done = false;
    if (allowFreshArrival) {
      const freshPool = queryHeroSeatCandidates(
        db,
        "m.created_at >= datetime('now', '-7 days')",
        [],
        heroIds,
        60
      );
      if (freshPool.length > 0) {
        const seat5 = pickBestHeroRow([() => freshPool], {
          curatedDay,
          seed,
          slotKey: 'fresh_arrival',
          scoreBoost: (r) => (r.is_fresh_3d ? 1.5 : 0.4),
        });
        if (seat5) {
          pushHero('fresh_arrival', '新入片库', 'FRESH ARRIVAL', seat5, { isFresh7d: true });
          seat5Done = true;
        }
      }
    }

    if (!seat5Done && userId) {
      const wlPool = queryHeroSeatCandidates(db, "u.status = 'watchlist'", [], heroIds, 60, userId);
      if (wlPool.length > 0) {
        const seat5 = pickBestHeroRow([() => wlPool], {
          curatedDay,
          seed,
          slotKey: 'watchlist_radar',
        });
        if (seat5) {
          pushHero('watchlist_radar', '片单雷达', 'FROM WATCHLIST', seat5);
          seat5Done = true;
        }
      }
    }

    if (!seat5Done) {
      const gemPool = pickBestHeroRow(
        [
          () =>
            queryHeroSeatCandidates(
              db,
              'm.effective_rating >= 7.6 AND m.vote_count BETWEEN 1 AND 2500',
              [],
              heroIds
            ),
          () => queryHeroSeatCandidates(db, 'm.effective_rating >= 7.6', [], heroIds),
          () => queryHeroSeatCandidates(db, '1=1', [], heroIds),
        ],
        {
          curatedDay,
          seed,
          slotKey: 'editors_pick',
          scoreBoost: (r) => (r.vote_count > 0 && r.vote_count <= 2500 ? 0.25 : 0),
        }
      );
      pushHero('editors_pick', '编辑私藏', "EDITOR'S PICK", gemPool);
    }
  }

  // --- Watching (authoritative, does NOT filter by usedIds) ---
  const watchingIds = userId
    ? (
        db
          .prepare(
            `SELECT m.id
             FROM media_items m
             JOIN userdata.user_states u
               ON u.user_id = ? AND u.tmdb_id = m.tmdb_id AND u.media_type = m.media_type
             WHERE u.status = 'watching'
             ORDER BY u.updated_at DESC
             LIMIT 12`
          )
          .all(userId) as { id: number }[]
      ).map((r) => r.id)
    : [];

  // --- Trending (16:9, soft dedup against usedIds) ---
  const trendingPool = db
    .prepare(
      `${ls.sql}
       WHERE ${ls.notSkipped}
       ORDER BY
         CASE WHEN m.release_year >= ? OR m.source_tag = 'trending' THEN 0 ELSE 1 END,
         CASE WHEN m.source_tag = 'trending' THEN 0 ELSE 1 END,
         m.popularity DESC,
         m.effective_rating DESC
       LIMIT 80`
    )
    .all(currentYear - 2) as unknown as LiteCuratorRow[];
  const trendingMaxPop = trendingPool.reduce((m, r) => Math.max(m, r.popularity), 1);
  const trendingPicked = pickWithSoftDedup(
    trendingPool.map((row) => {
      const recency = row.release_year && row.release_year >= currentYear - 2 ? 0.25 : 0;
      const sourceBoost = row.source_tag === 'trending' ? 0.2 : 0;
      const freshBoost = allowFreshArrival && row.is_fresh_7d ? 0.3 : 0;
      const popBoost = 0.25 * normPop(row.popularity, trendingMaxPop);
      const jitter = fnv1a01(`${curatedDay}:${seed}:trending:${row.id}`);
      return { item: row, score: recency + sourceBoost + freshBoost + popBoost + jitter };
    }),
    12,
    usedIds
  );

  // --- Tonight Initial (soft dedup against usedIds) ---
  const tonightCandidate = pickTonightInitialCandidate(db, {
    curatedDay,
    seed,
    usedIds,
    totalItems,
    allowFreshTag: allowFreshArrival,
    userId,
  });
  if (tonightCandidate) {
    usedIds.add(tonightCandidate.id);
  }

  // --- Top 10 Boards (anti-bias Bayesian ranking across recent / movie / tv / all_time) ---
  const top10BoardIds = queryTop10Boards(db, { totalItems, curatedDay, userId });
  const top10Ids = top10BoardIds.all_time;

  // --- Recommended ("因为你喜欢...", rotating anchor across recent 5 watched/watching) ---
  let recAnchor: { id: number; title_zh: string | null; title_original: string } | null = null;
  let recIds: number[] = [];

  const primaryAnchors = userId
    ? (db
        .prepare(
          `SELECT m.id, m.title_zh, m.title_original
           FROM userdata.user_states u
           JOIN media_items m ON m.tmdb_id = u.tmdb_id AND m.media_type = u.media_type
           WHERE u.user_id = ?
             AND u.status IN ('watched', 'watching')
             AND EXISTS (
               SELECT 1 FROM media_relations r
               JOIN media_items tm ON tm.id = r.target_media_id
               LEFT JOIN userdata.user_states tu
                 ON tu.user_id = ? AND tu.tmdb_id = tm.tmdb_id AND tu.media_type = tm.media_type
               WHERE r.source_media_id = m.id
                 AND (tu.status IS NULL OR tu.status != 'skipped')
             )
           ORDER BY u.updated_at DESC
           LIMIT 5`
        )
        .all(userId, userId) as { id: number; title_zh: string | null; title_original: string }[])
    : [];

  const anchorCandidates = !userId
    ? []
    : primaryAnchors.length > 0
      ? primaryAnchors
      : (db
          .prepare(
            `SELECT m.id, m.title_zh, m.title_original
             FROM userdata.user_states u
             JOIN media_items m ON m.tmdb_id = u.tmdb_id AND m.media_type = u.media_type
             WHERE u.user_id = ?
               AND u.status = 'watchlist'
               AND EXISTS (
                 SELECT 1 FROM media_relations r
                 JOIN media_items tm ON tm.id = r.target_media_id
                 LEFT JOIN userdata.user_states tu
                   ON tu.user_id = ? AND tu.tmdb_id = tm.tmdb_id AND tu.media_type = tm.media_type
                 WHERE r.source_media_id = m.id
                   AND (tu.status IS NULL OR tu.status != 'skipped')
               )
             ORDER BY u.updated_at DESC
             LIMIT 5`
          )
          .all(userId, userId) as { id: number; title_zh: string | null; title_original: string }[]);

  if (anchorCandidates.length > 0) {
    anchorCandidates.sort(
      (a, b) =>
        fnv1a01(`${curatedDay}:${seed}:rec_anchor:${b.id}`) -
          fnv1a01(`${curatedDay}:${seed}:rec_anchor:${a.id}`) || a.id - b.id
    );
    recAnchor = anchorCandidates[0];
    recIds = (
      db
        .prepare(
          `SELECT m.id
           FROM media_relations r
           JOIN media_items m ON m.id = r.target_media_id
           ${userJoinSql}
           WHERE r.source_media_id = ?
             AND ${ls.notSkipped}
           ORDER BY r.rank ASC
           LIMIT 10`
        )
        .all(recAnchor.id) as { id: number }[]
    ).map((r) => r.id);
  }

  // --- Trailer Lounge (up to 5, soft dedup + mild media_type/language diversity, NO /media/yt/*) ---
  const trailerRows = db
    .prepare(
      `SELECT
         m.id,
         m.media_type,
         m.original_language,
         m.effective_rating,
         m.popularity,
         v.youtube_key,
         v.title AS video_title,
         v.video_type,
         v.language AS video_language
       FROM (
         SELECT m2.id
         FROM media_items m2
         ${uid > 0 ? `LEFT JOIN userdata.user_states u2 ON u2.user_id = ${uid} AND u2.tmdb_id = m2.tmdb_id AND u2.media_type = m2.media_type` : ''}
         WHERE m2.backdrop_path IS NOT NULL
           AND ${uid > 0 ? `(u2.status IS NULL OR u2.status != 'skipped')` : '1=1'}
           AND EXISTS (
             SELECT 1 FROM media_videos v2
             WHERE v2.media_id = m2.id AND v2.video_type IN ('Trailer', 'Teaser')
           )
         ORDER BY m2.effective_rating DESC, m2.popularity DESC
         LIMIT 60
       ) cand
       JOIN media_items m ON m.id = cand.id
       JOIN media_videos v ON v.media_id = m.id AND v.video_type IN ('Trailer', 'Teaser')
       ORDER BY
         m.effective_rating DESC,
         m.popularity DESC,
         CASE v.video_type WHEN 'Trailer' THEN 0 ELSE 1 END,
         CASE
           WHEN v.language IN ('zh', 'zh-CN', 'zh-TW', 'zh-HK') THEN 0
           WHEN v.language = 'en' THEN 1
           ELSE 2
         END,
         v.id ASC`
    )
    .all() as unknown as TrailerCandidate[];

  const bestTrailerByMedia = new Map<number, TrailerCandidate>();
  for (const row of trailerRows) {
    if (!bestTrailerByMedia.has(row.id)) {
      bestTrailerByMedia.set(row.id, row);
    }
  }

  const trailerPool = Array.from(bestTrailerByMedia.values()).map((cand) => ({
    cand,
    baseScore: 0.4 * normRating(cand.effective_rating) + fnv1a01(`${curatedDay}:${seed}:trailer:${cand.id}`),
  }));

  const selectedTrailers: TrailerCandidate[] = [];
  const pickedTrailerIds = new Set<number>();
  const seenTypes = new Set<string>();
  const seenLangs = new Set<string>();

  while (selectedTrailers.length < 5 && pickedTrailerIds.size < trailerPool.length) {
    const remaining = trailerPool.filter((e) => !pickedTrailerIds.has(e.cand.id));
    const fresh = remaining.filter((e) => !usedIds.has(e.cand.id));
    const pool = fresh.length > 0 ? fresh : remaining;

    let best = pool[0];
    let bestScore = -Infinity;
    for (const entry of pool) {
      let diversity = 0;
      if (!seenTypes.has(entry.cand.media_type)) diversity += 0.25;
      const langKey = (entry.cand.original_language || 'unknown').toLowerCase();
      if (!seenLangs.has(langKey)) diversity += 0.25;
      const total = entry.baseScore + diversity;
      if (total > bestScore || (total === bestScore && entry.cand.id < best.cand.id)) {
        best = entry;
        bestScore = total;
      }
    }

    selectedTrailers.push(best.cand);
    pickedTrailerIds.add(best.cand.id);
    seenTypes.add(best.cand.media_type);
    seenLangs.add((best.cand.original_language || 'unknown').toLowerCase());
  }
  for (const t of selectedTrailers) usedIds.add(t.id);

  // --- Archaeology (daily rotating compliant theme, soft dedup) ---
  let chosenTheme: ArchaeologyThemeDef = CLASSIC_ARCHIVE_FALLBACK;
  let themeTotalCount = 0;
  const heroExcludeArr = Array.from(heroIds);
  const heroNotInSql =
    heroExcludeArr.length > 0
      ? ` AND m.id NOT IN (${heroExcludeArr.map(() => '?').join(',')})`
      : '';

  if (totalItems >= 40) {
    const allThemes = buildArchaeologyThemes(currentMonth);
    const qualified: { theme: ArchaeologyThemeDef; count: number }[] = [];
    for (const theme of allThemes) {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS cnt,
                  SUM(CASE WHEN 1=1${heroNotInSql} THEN 1 ELSE 0 END) AS non_hero_cnt
           FROM media_items m
           ${userJoinSql}
           WHERE ${ls.notSkipped} AND (${theme.whereSql})`
        )
        .get(...heroExcludeArr, ...theme.params) as { cnt: number; non_hero_cnt: number | null };
      const cnt = Number(row.cnt || 0);
      const nonHeroCnt = Number(row.non_hero_cnt ?? cnt);
      if (nonHeroCnt >= 6) qualified.push({ theme, count: cnt });
    }
    if (qualified.length > 0) {
      qualified.sort(
        (a, b) =>
          fnv1a01(`${curatedDay}:${seed}:arch_theme:${b.theme.themeKey}`) -
            fnv1a01(`${curatedDay}:${seed}:arch_theme:${a.theme.themeKey}`) ||
          a.theme.themeKey.localeCompare(b.theme.themeKey)
      );
      chosenTheme = qualified[0].theme;
      themeTotalCount = qualified[0].count;
    }
  }

  if (themeTotalCount === 0 && totalItems > 0) {
    const row = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM media_items m
         ${userJoinSql}
         WHERE ${ls.notSkipped} AND (${chosenTheme.whereSql})`
      )
      .get(...chosenTheme.params) as { cnt: number };
    themeTotalCount = Number(row.cnt || 0);
  }

  const archPool =
    totalItems > 0
      ? (db
          .prepare(
            `${ls.sql}
             WHERE ${ls.notSkipped} AND (${chosenTheme.whereSql})
             ORDER BY m.effective_rating DESC, m.popularity DESC
             LIMIT 80`
          )
          .all(...chosenTheme.params) as unknown as LiteCuratorRow[])
      : [];

  const nonHeroArchPool = archPool.filter((row) => !heroIds.has(row.id));
  const effectiveArchPool = nonHeroArchPool.length >= 6 ? nonHeroArchPool : archPool;

  const archPicked = pickWithSoftDedup(
    effectiveArchPool.map((row) => ({
      item: row,
      score:
        0.4 * normRating(row.effective_rating) +
        fnv1a01(`${curatedDay}:${seed}:arch:${chosenTheme.themeKey}:${row.id}`),
    })),
    12,
    usedIds
  );
  const archSubtitle = buildArchaeologySubtitle(themeTotalCount, archPicked);

  // --- Stage 3: Single batch hydration across all selected IDs ---
  const allIds = new Set<number>();
  for (const h of heroChoices) allIds.add(h.row.id);
  for (const id of watchingIds) allIds.add(id);
  for (const t of trendingPicked) allIds.add(t.id);
  if (tonightCandidate) allIds.add(tonightCandidate.id);
  for (const id of top10Ids) allIds.add(id);
  for (const board of Object.values(top10BoardIds)) {
    for (const id of board) allIds.add(id);
  }
  for (const id of recIds) allIds.add(id);
  for (const tr of selectedTrailers) allIds.add(tr.id);
  for (const a of archPicked) allIds.add(a.id);

  const cardById = new Map<number, MediaCard>();
  if (allIds.size > 0) {
    const idList = Array.from(allIds);
    const placeholders = idList.map(() => '?').join(',');
    const rawRows = db
      .prepare(`${mediaSelectWithUser(userId)} WHERE m.id IN (${placeholders})`)
      .all(...idList) as unknown as RawMediaRow[];
    for (const card of hydrateMediaCards(db, rawRows)) {
      cardById.set(card.id, card);
    }
  }

  const pickCards = (ids: number[]): MediaCard[] =>
    ids.map((id) => cardById.get(id)).filter((c): c is MediaCard => Boolean(c));

  const hero: HomeHeroItem[] = heroChoices
    .map((h) => {
      const card = cardById.get(h.row.id);
      if (!card) return null;
      return {
        ...card,
        slotKey: h.slotKey,
        kickerZh: h.kickerZh,
        kickerEn: h.kickerEn,
        reasonZh: h.reasonZh,
        reasonEn: h.reasonEn,
      };
    })
    .filter((item): item is HomeHeroItem => item !== null);

  let tonightInitial: TonightPickItem | null = null;
  if (tonightCandidate) {
    const media = cardById.get(tonightCandidate.id);
    if (media) {
      tonightInitial = {
        media,
        mood: tonightCandidate.mood,
        kickerZh: tonightCandidate.kickerZh,
        kickerEn: tonightCandidate.kickerEn,
        reasonZh: tonightCandidate.reasonZh,
        reasonEn: tonightCandidate.reasonEn,
        credits: fetchTonightCredits(db, tonightCandidate.id),
        poolCount: tonightCandidate.poolCount,
      };
    }
  }

  const trailerLounge: HomeTrailerItem[] = selectedTrailers
    .map((t) => {
      const media = cardById.get(t.id);
      if (!media) return null;
      return {
        media,
        youtubeKey: t.youtube_key,
        videoTitle: t.video_title,
        videoType: t.video_type,
        language: t.video_language,
      };
    })
    .filter((item): item is HomeTrailerItem => item !== null);

  const recommendedItems = pickCards(recIds);
  const recommended: HomePayload['recommended'] =
    recAnchor && recommendedItems.length > 0
      ? {
          anchorTitleZh: recAnchor.title_zh,
          anchorTitleOriginal: recAnchor.title_original,
          items: recommendedItems,
        }
      : null;

  const archaeology: HomeArchaeologySection = {
    themeKey: chosenTheme.themeKey,
    titleZh: chosenTheme.titleZh,
    titleEn: chosenTheme.titleEn,
    subtitleZh: archSubtitle.zh,
    subtitleEn: archSubtitle.en,
    catalogUrl: chosenTheme.catalogUrl,
    items: pickCards(archPicked.map((a) => a.id)),
  };

  const awardsShowcase = buildAwardsShowcase(db, { userId });

  return {
    curatedDay,
    seed,
    isCustomSeed,
    hero,
    watching: pickCards(watchingIds),
    trending: pickCards(trendingPicked.map((t) => t.id)),
    tonightInitial,
    watchlistCount,
    top10: pickCards(top10Ids),
    top10Boards: {
      recent: pickCards(top10BoardIds.recent),
      movie: pickCards(top10BoardIds.movie),
      tv: pickCards(top10BoardIds.tv),
      all_time: pickCards(top10BoardIds.all_time),
    },
    recommended,
    trailerLounge,
    archaeology,
    genreCovers: {},
    awardsShowcase,
    stats: {
      totalItems,
      demoItems,
      realItems: Math.max(0, totalItems - demoItems),
    },
  };
}
