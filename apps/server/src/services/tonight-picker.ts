import {
  getGenreLabel,
  type CreditPerson,
  type MediaCard,
  type TonightCreditBrief,
  type TonightMoodKey,
  type TonightPickItem,
  type TonightPickResponse,
} from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { hydrateMediaCards, mediaSelectWithUser, mediaUrlFromPath, safeUserId, type RawMediaRow } from '../db/mapper.js';

const COUNTRY_NAMES_ZH: Record<string, string> = {
  CN: '中国',
  HK: '中国香港',
  TW: '中国台湾',
  US: '美国',
  GB: '英国',
  JP: '日本',
  KR: '韩国',
  FR: '法国',
  DE: '德国',
  IT: '意大利',
  ES: '西班牙',
  CA: '加拿大',
  AU: '澳大利亚',
  NZ: '新西兰',
  SE: '瑞典',
  NO: '挪威',
  DK: '丹麦',
  FI: '芬兰',
  IS: '冰岛',
  IE: '爱尔兰',
  NL: '荷兰',
  BE: '比利时',
  CH: '瑞士',
  AT: '奥地利',
  PL: '波兰',
  CZ: '捷克',
  RU: '俄罗斯',
  IN: '印度',
  TH: '泰国',
  SG: '新加坡',
  MY: '马来西亚',
  BR: '巴西',
  MX: '墨西哥',
  AR: '阿根廷',
  IR: '伊朗',
};

const COUNTRY_NAMES_EN: Record<string, string> = {
  CN: 'China',
  HK: 'Hong Kong',
  TW: 'Taiwan',
  US: 'USA',
  GB: 'UK',
  JP: 'Japan',
  KR: 'South Korea',
  FR: 'France',
  DE: 'Germany',
  IT: 'Italy',
  ES: 'Spain',
  CA: 'Canada',
  AU: 'Australia',
  NZ: 'New Zealand',
  SE: 'Sweden',
  NO: 'Norway',
  DK: 'Denmark',
  FI: 'Finland',
  IS: 'Iceland',
  IE: 'Ireland',
  NL: 'Netherlands',
  BE: 'Belgium',
  CH: 'Switzerland',
  AT: 'Austria',
  PL: 'Poland',
  CZ: 'Czechia',
  RU: 'Russia',
  IN: 'India',
  TH: 'Thailand',
  SG: 'Singapore',
  MY: 'Malaysia',
  BR: 'Brazil',
  MX: 'Mexico',
  AR: 'Argentina',
  IR: 'Iran',
};

const VALID_MOODS: ReadonlySet<TonightMoodKey> = new Set([
  'all',
  'quick',
  'masterpiece',
  'hidden_gem',
  'recent',
  'watchlist',
]);

export const MOOD_KICKERS: Record<TonightMoodKey, { zh: string; en: string }> = {
  all: { zh: '今日首推', en: "EDITOR'S PICK" },
  quick: { zh: '轻松短片', en: 'QUICK WATCH' },
  masterpiece: { zh: '8.0+ 闭眼看', en: 'ACCLAIMED 8.0+' },
  hidden_gem: { zh: '冷门遗珠', en: 'HIDDEN GEM' },
  recent: { zh: '近期新片', en: 'RECENT PICK' },
  watchlist: { zh: '从我想看抽', en: 'FROM WATCHLIST' },
};

const DAY_MS = 86_400_000;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Deterministic 32-bit FNV-1a hash normalized to [0, 1).
 */
export function fnv1a01(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 0x100000000;
}

/**
 * Resolve curated day (YYYY-MM-DD).
 * Defaults to Asia/Shanghai today; accepts rawDay only if it is a valid calendar date within UTC ±1 day.
 */
export function resolveCuratedDay(rawDay?: string, now: Date = new Date()): string {
  const shanghaiToday = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

  if (!rawDay) return shanghaiToday;
  const trimmed = rawDay.trim();
  const match = DAY_RE.exec(trimmed);
  if (!match) return shanghaiToday;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return shanghaiToday;
  }

  const serverUtcToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (Math.abs(parsed.getTime() - serverUtcToday) > DAY_MS) {
    return shanghaiToday;
  }
  return trimmed;
}

/**
 * Parse comma-separated positive integer IDs, preserving order (last entry = most recently shown).
 */
export function parseExcludeIds(raw?: string): number[] {
  if (!raw) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const part of raw.split(',')) {
    const n = Number(part.trim());
    if (Number.isInteger(n) && n > 0 && !seen.has(n)) {
      seen.add(n);
      out.push(n);
      if (out.length >= 200) break;
    }
  }
  return out;
}

/**
 * Pick one item from pool excluding excludeIds.
 * When all items are excluded, resets the pool while still avoiding the immediately last shown item if pool.length > 1.
 */
export function pickExcluding<T extends { id: number }>(
  pool: T[],
  excludeIds: number[],
  scoreFn?: (item: T) => number
): T | null {
  if (pool.length === 0) return null;

  const excludeSet = new Set(excludeIds);
  let effectivePool = pool.filter((item) => !excludeSet.has(item.id));
  if (effectivePool.length === 0) {
    if (pool.length > 1 && excludeIds.length > 0) {
      const lastId = excludeIds[excludeIds.length - 1];
      const withoutLast = pool.filter((item) => item.id !== lastId);
      effectivePool = withoutLast.length > 0 ? withoutLast : pool;
    } else {
      effectivePool = pool;
    }
  }

  if (scoreFn) {
    let best = effectivePool[0];
    let bestScore = scoreFn(best);
    for (let i = 1; i < effectivePool.length; i++) {
      const s = scoreFn(effectivePool[i]);
      if (s > bestScore || (s === bestScore && effectivePool[i].id < best.id)) {
        best = effectivePool[i];
        bestScore = s;
      }
    }
    return best;
  }

  const idx = Math.floor(Math.random() * effectivePool.length);
  return effectivePool[idx];
}

export function formatCountryLabel(code: string | null | undefined, lang: 'zh' | 'en'): string | null {
  if (!code) return null;
  const upper = code.trim().toUpperCase();
  if (!upper) return null;
  const map = lang === 'zh' ? COUNTRY_NAMES_ZH : COUNTRY_NAMES_EN;
  return map[upper] ?? upper;
}

export interface RealReasonInput {
  releaseYear: number | null;
  releaseDate: string | null;
  effectiveRating: number | null;
  originCountry: string | null;
  runtimeMinutes?: number | null;
  mediaType?: 'movie' | 'tv';
  primaryGenreKey?: string | null;
  currentMonth?: string | null;
  isFresh7d?: boolean;
  mood?: TonightMoodKey;
}

/**
 * Assemble honest reason strings strictly from real metadata (never inventing quotes or fake stats).
 */
export function formatRealReason(input: RealReasonInput): { zh: string; en: string } {
  const partsZh: string[] = [];
  const partsEn: string[] = [];

  if (input.isFresh7d) {
    partsZh.push('近 7 天新入片库');
    partsEn.push('Added this week');
  } else if (
    input.releaseYear &&
    input.releaseDate &&
    input.currentMonth &&
    input.releaseDate.slice(5, 7) === input.currentMonth
  ) {
    const m = Number(input.currentMonth);
    if (Number.isInteger(m) && m >= 1 && m <= 12) {
      partsZh.push(`${input.releaseYear} · ${m}月上映纪念`);
      partsEn.push(`${input.releaseYear} · Released in month ${m}`);
    } else {
      partsZh.push(String(input.releaseYear));
      partsEn.push(String(input.releaseYear));
    }
  } else if (input.releaseYear) {
    partsZh.push(String(input.releaseYear));
    partsEn.push(String(input.releaseYear));
  }

  if (input.effectiveRating != null && input.effectiveRating > 0) {
    const r = input.effectiveRating.toFixed(1);
    partsZh.push(`评分 ${r}`);
    partsEn.push(`Rated ${r}`);
  }

  if (input.mood === 'quick' && input.runtimeMinutes && input.runtimeMinutes > 0) {
    if (input.mediaType === 'tv') {
      partsZh.push(`单集 ${input.runtimeMinutes} 分钟`);
      partsEn.push(`${input.runtimeMinutes}m / ep`);
    } else {
      partsZh.push(`${input.runtimeMinutes} 分钟`);
      partsEn.push(`${input.runtimeMinutes}m`);
    }
  } else if (input.primaryGenreKey) {
    partsZh.push(getGenreLabel(input.primaryGenreKey, 'zh'));
    partsEn.push(getGenreLabel(input.primaryGenreKey, 'en'));
  }

  const countryZh = formatCountryLabel(input.originCountry, 'zh');
  const countryEn = formatCountryLabel(input.originCountry, 'en');
  if (partsZh.length < 3 && countryZh) {
    partsZh.push(countryZh);
  }
  if (partsEn.length < 3 && countryEn) {
    partsEn.push(countryEn);
  }

  return {
    zh: partsZh.slice(0, 3).join(' · '),
    en: partsEn.slice(0, 3).join(' · '),
  };
}

/**
 * Fetch up to 3 featured credits: prefer 1 director + 2 cast (with profile_path prioritized).
 */
export function fetchTonightCredits(db: CineboxDb, mediaId: number): TonightCreditBrief[] {
  const rows = db
    .prepare(
      `SELECT p.id, p.name_zh, p.name_original, p.profile_path, mc.role_type, mc.display_order
       FROM media_credits mc
       JOIN people p ON p.id = mc.person_id
       WHERE mc.media_id = ?
       ORDER BY
         CASE WHEN p.profile_path IS NOT NULL AND p.profile_path != '' THEN 0 ELSE 1 END,
         mc.display_order ASC,
         p.id ASC`
    )
    .all(mediaId) as {
    id: number;
    name_zh: string | null;
    name_original: string;
    profile_path: string | null;
    role_type: CreditPerson['roleType'];
    display_order: number;
  }[];

  if (rows.length === 0) return [];

  const picked: TonightCreditBrief[] = [];
  const used = new Set<number>();
  const pushRow = (r: (typeof rows)[number]) => {
    if (used.has(r.id) || picked.length >= 3) return;
    used.add(r.id);
    picked.push({
      id: r.id,
      nameZh: r.name_zh,
      nameOriginal: r.name_original,
      profileUrl: mediaUrlFromPath(r.profile_path),
      roleType: r.role_type,
    });
  };

  // Up to 1 director first
  const director = rows.find((r) => r.role_type === 'director');
  if (director) pushRow(director);

  // Up to 2 cast members
  for (const r of rows) {
    if (picked.length >= 3) break;
    if (r.role_type === 'cast') pushRow(r);
  }

  // Backfill remaining slots from other roles if still < 3
  for (const r of rows) {
    if (picked.length >= 3) break;
    pushRow(r);
  }

  return picked;
}

interface LiteTonightRow {
  id: number;
  media_type: 'movie' | 'tv';
  release_year: number | null;
  release_date: string | null;
  runtime_minutes: number | null;
  origin_country: string | null;
  effective_rating: number;
  vote_count: number;
  popularity: number;
  backdrop_path: string | null;
  has_director_avatar: number;
  has_zh_copy: number;
  is_fresh_7d: number;
  primary_genre: string | null;
}

function moodThresholds(totalItems: number, currentYear: number) {
  return {
    masterpieceMinVotes: totalItems > 20 ? 150 : 10,
    hiddenGemMinVotes: totalItems > 40 ? 50 : 1,
    recentMinYear: currentYear - 2,
  };
}

const RELEASED_SQL = `(m.release_date IS NULL OR m.release_date = '' OR m.release_date <= ?)`;
const QUICK_CONDITION_SQL = `((m.media_type = 'movie' AND m.runtime_minutes BETWEEN 60 AND 115) OR (m.media_type = 'tv' AND m.runtime_minutes BETWEEN 15 AND 45))`;

export function getAvailableTonightMoods(
  db: CineboxDb,
  opts: { curatedDay: string; readOnly?: boolean; totalItems?: number; userId?: number | null }
): { availableMoods: TonightMoodKey[]; totalItems: number; watchlistCount: number } {
  const uid = safeUserId(opts.userId);
  const totalItems =
    opts.totalItems ??
    Number((db.prepare(`SELECT COUNT(*) AS cnt FROM media_items`).get() as { cnt: number }).cnt || 0);
  const currentYear = Number(opts.curatedDay.slice(0, 4));
  const { masterpieceMinVotes, hiddenGemMinVotes, recentMinYear } = moodThresholds(totalItems, currentYear);

  const joinSql =
    uid > 0
      ? `LEFT JOIN userdata.user_states u ON u.user_id = ${uid} AND u.tmdb_id = m.tmdb_id AND u.media_type = m.media_type`
      : '';
  const notSkipped = uid > 0 ? `(u.status IS NULL OR u.status != 'skipped')` : '1=1';
  const wlSum = uid > 0 ? `SUM(CASE WHEN u.status = 'watchlist' THEN 1 ELSE 0 END)` : '0';

  const row = db
    .prepare(
      `SELECT
         COUNT(*) AS active_cnt,
         SUM(CASE WHEN ${QUICK_CONDITION_SQL} THEN 1 ELSE 0 END) AS quick_cnt,
         SUM(CASE WHEN m.effective_rating >= 8.0 AND m.vote_count >= ? THEN 1 ELSE 0 END) AS masterpiece_cnt,
         SUM(CASE WHEN m.effective_rating >= 7.6 AND m.vote_count BETWEEN ? AND 2500 THEN 1 ELSE 0 END) AS hidden_gem_cnt,
         SUM(CASE WHEN m.release_year >= ? AND m.effective_rating >= 6.8 THEN 1 ELSE 0 END) AS recent_cnt,
         ${wlSum} AS watchlist_cnt
       FROM media_items m
       ${joinSql}
       WHERE ${notSkipped} AND ${RELEASED_SQL}`
    )
    .get(masterpieceMinVotes, hiddenGemMinVotes, recentMinYear, opts.curatedDay) as {
    active_cnt: number;
    quick_cnt: number | null;
    masterpiece_cnt: number | null;
    hidden_gem_cnt: number | null;
    recent_cnt: number | null;
    watchlist_cnt: number | null;
  };

  const watchlistCount = Number(row.watchlist_cnt || 0);
  const moods: TonightMoodKey[] = [];
  if (Number(row.active_cnt || 0) > 0) moods.push('all');
  if (Number(row.quick_cnt || 0) >= 3) moods.push('quick');
  if (Number(row.masterpiece_cnt || 0) >= 1) moods.push('masterpiece');
  if (Number(row.hidden_gem_cnt || 0) >= 1) moods.push('hidden_gem');
  if (Number(row.recent_cnt || 0) >= 1) moods.push('recent');
  if (uid > 0 && watchlistCount > 0) moods.push('watchlist');

  return { availableMoods: moods, totalItems, watchlistCount };
}

function queryMoodCandidates(
  db: CineboxDb,
  mood: TonightMoodKey,
  totalItems: number,
  curatedDay: string,
  limit = 120,
  userId?: number | null
): LiteTonightRow[] {
  const uid = safeUserId(userId);
  const currentYear = Number(curatedDay.slice(0, 4));
  const { masterpieceMinVotes, hiddenGemMinVotes, recentMinYear } = moodThresholds(totalItems, currentYear);
  const joinSql =
    uid > 0
      ? `LEFT JOIN userdata.user_states u ON u.user_id = ${uid} AND u.tmdb_id = m.tmdb_id AND u.media_type = m.media_type`
      : '';
  const notSkipped = uid > 0 ? `(u.status IS NULL OR u.status != 'skipped')` : '1=1';

  const selectCols = `
    SELECT
      m.id,
      m.media_type,
      m.release_year,
      m.release_date,
      m.runtime_minutes,
      m.origin_country,
      m.effective_rating,
      m.vote_count,
      m.popularity,
      m.backdrop_path,
      CASE WHEN EXISTS (
        SELECT 1 FROM media_credits mc
        JOIN people p ON p.id = mc.person_id
        WHERE mc.media_id = m.id AND mc.role_type = 'director'
          AND p.profile_path IS NOT NULL AND p.profile_path != ''
      ) THEN 1 ELSE 0 END AS has_director_avatar,
      CASE WHEN (
        (m.tagline_zh IS NOT NULL AND m.tagline_zh != '') OR
        (m.overview_zh_refined IS NOT NULL AND m.overview_zh_refined != '') OR
        (m.overview_zh IS NOT NULL AND m.overview_zh != '')
      ) THEN 1 ELSE 0 END AS has_zh_copy,
      CASE WHEN m.created_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END AS is_fresh_7d,
      (SELECT mg.genre_key FROM media_genres mg WHERE mg.media_id = m.id LIMIT 1) AS primary_genre
    FROM media_items m
    ${joinSql}
  `;

  if (mood === 'all') {
    const strict = db
      .prepare(
        `${selectCols}
         WHERE ${notSkipped}
           AND ${RELEASED_SQL}
           AND m.backdrop_path IS NOT NULL
           AND m.effective_rating >= 7.6
         ORDER BY m.effective_rating DESC, m.popularity DESC
         LIMIT ?`
      )
      .all(curatedDay, limit) as unknown as LiteTonightRow[];
    if (strict.length > 0) return strict;

    const withBackdrop = db
      .prepare(
        `${selectCols}
         WHERE ${notSkipped}
           AND ${RELEASED_SQL}
           AND m.backdrop_path IS NOT NULL
         ORDER BY m.effective_rating DESC, m.popularity DESC
         LIMIT ?`
      )
      .all(curatedDay, limit) as unknown as LiteTonightRow[];
    if (withBackdrop.length > 0) return withBackdrop;

    return db
      .prepare(
        `${selectCols}
         WHERE ${notSkipped}
           AND ${RELEASED_SQL}
         ORDER BY m.effective_rating DESC, m.popularity DESC
         LIMIT ?`
      )
      .all(curatedDay, limit) as unknown as LiteTonightRow[];
  }

  if (mood === 'quick') {
    const strict = db
      .prepare(
        `${selectCols}
         WHERE ${notSkipped}
           AND ${RELEASED_SQL}
           AND ${QUICK_CONDITION_SQL}
         ORDER BY m.effective_rating DESC, m.popularity DESC
         LIMIT ?`
      )
      .all(curatedDay, limit) as unknown as LiteTonightRow[];
    if (strict.length > 0) return strict;

    return db
      .prepare(
        `${selectCols}
         WHERE ${notSkipped}
           AND ${RELEASED_SQL}
           AND m.runtime_minutes IS NOT NULL
         ORDER BY m.runtime_minutes ASC, m.effective_rating DESC
         LIMIT ?`
      )
      .all(curatedDay, Math.min(limit, 24)) as unknown as LiteTonightRow[];
  }

  if (mood === 'masterpiece') {
    return db
      .prepare(
        `${selectCols}
         WHERE ${notSkipped}
           AND ${RELEASED_SQL}
           AND m.effective_rating >= 8.0
           AND m.vote_count >= ?
         ORDER BY m.effective_rating DESC, m.popularity DESC
         LIMIT ?`
      )
      .all(curatedDay, masterpieceMinVotes, limit) as unknown as LiteTonightRow[];
  }

  if (mood === 'hidden_gem') {
    return db
      .prepare(
        `${selectCols}
         WHERE ${notSkipped}
           AND ${RELEASED_SQL}
           AND m.effective_rating >= 7.6
           AND m.vote_count BETWEEN ? AND 2500
         ORDER BY m.effective_rating DESC, m.vote_count ASC
         LIMIT ?`
      )
      .all(curatedDay, hiddenGemMinVotes, limit) as unknown as LiteTonightRow[];
  }

  if (mood === 'recent') {
    return db
      .prepare(
        `${selectCols}
         WHERE ${notSkipped}
           AND ${RELEASED_SQL}
           AND m.release_year >= ?
           AND m.effective_rating >= 6.8
         ORDER BY m.release_year DESC, m.effective_rating DESC
         LIMIT ?`
      )
      .all(curatedDay, recentMinYear, limit) as unknown as LiteTonightRow[];
  }

  // watchlist (strict: never fall back to non-watchlist)
  if (uid < 0) return [];
  return db
    .prepare(
      `${selectCols}
       WHERE u.status = 'watchlist'
         AND ${RELEASED_SQL}
       ORDER BY u.updated_at DESC, m.effective_rating DESC
       LIMIT ?`
    )
    .all(curatedDay, limit) as unknown as LiteTonightRow[];
}

export interface TonightInitialCandidate {
  id: number;
  mood: TonightMoodKey;
  kickerZh: string;
  kickerEn: string;
  reasonZh: string;
  reasonEn: string;
  poolCount: number;
}

/**
 * Deterministic Stage 1+2 selection for HomePayload.tonightInitial.
 * Caller hydrates media card in Stage 3's single batch query and attaches fetchTonightCredits.
 */
export function pickTonightInitialCandidate(
  db: CineboxDb,
  opts: {
    curatedDay: string;
    seed: string;
    usedIds: Set<number>;
    totalItems: number;
    allowFreshTag?: boolean;
    userId?: number | null;
  }
): TonightInitialCandidate | null {
  if (opts.totalItems === 0) return null;
  const currentMonth = opts.curatedDay.slice(5, 7);
  const candidates = queryMoodCandidates(db, 'all', opts.totalItems, opts.curatedDay, 80, opts.userId);
  if (candidates.length === 0) return null;

  const scored = candidates.map((row) => {
    const ratingBonus = Math.min(0.4, Math.max(0, (row.effective_rating - 7.0) * 0.16));
    const directorBonus = row.has_director_avatar ? 0.3 : 0;
    const copyBonus = row.has_zh_copy ? 0.25 : 0;
    const dedupBonus = opts.usedIds.has(row.id) ? 0 : 1.2;
    const jitter = fnv1a01(`${opts.curatedDay}:${opts.seed}:tonight:all:${row.id}`);
    return { row, score: dedupBonus + ratingBonus + directorBonus + copyBonus + jitter };
  });

  scored.sort((a, b) => b.score - a.score || a.row.id - b.row.id);
  const winner = scored[0].row;
  const reason = formatRealReason({
    releaseYear: winner.release_year,
    releaseDate: winner.release_date,
    effectiveRating: winner.effective_rating,
    originCountry: winner.origin_country,
    runtimeMinutes: winner.runtime_minutes,
    mediaType: winner.media_type,
    primaryGenreKey: winner.primary_genre,
    currentMonth,
    isFresh7d: Boolean(opts.allowFreshTag && winner.is_fresh_7d),
    mood: 'all',
  });

  return {
    id: winner.id,
    mood: 'all',
    kickerZh: MOOD_KICKERS.all.zh,
    kickerEn: MOOD_KICKERS.all.en,
    reasonZh: reason.zh,
    reasonEn: reason.en,
    poolCount: candidates.length,
  };
}

/**
 * Interactive picker for GET /api/home/tonight.
 */
export function pickTonightInteractive(
  db: CineboxDb,
  opts: {
    mood?: string;
    excludeIds: number[];
    curatedDay: string;
    readOnly?: boolean;
    userId?: number | null;
  }
): TonightPickResponse {
  const uid = safeUserId(opts.userId);
  const { availableMoods, totalItems } = getAvailableTonightMoods(db, {
    curatedDay: opts.curatedDay,
    readOnly: opts.readOnly,
    userId: opts.userId,
  });

  const normalizedMood: TonightMoodKey =
    opts.mood && VALID_MOODS.has(opts.mood as TonightMoodKey)
      ? (opts.mood as TonightMoodKey)
      : 'all';

  if (uid < 0 && normalizedMood === 'watchlist') {
    return { item: null, availableMoods };
  }

  const currentMonth = opts.curatedDay.slice(5, 7);
  const candidates = queryMoodCandidates(db, normalizedMood, totalItems, opts.curatedDay, 120, opts.userId);
  if (candidates.length === 0) {
    return { item: null, availableMoods };
  }

  const winner = pickExcluding(candidates, opts.excludeIds);
  if (!winner) {
    return { item: null, availableMoods };
  }

  const rawRow = db
    .prepare(`${mediaSelectWithUser(opts.userId)} WHERE m.id = ?`)
    .get(winner.id) as unknown as RawMediaRow | undefined;
  if (!rawRow) {
    return { item: null, availableMoods };
  }

  const media = hydrateMediaCards(db, [rawRow])[0];
  const credits = fetchTonightCredits(db, winner.id);
  const reason = formatRealReason({
    releaseYear: winner.release_year,
    releaseDate: winner.release_date,
    effectiveRating: winner.effective_rating,
    originCountry: winner.origin_country,
    runtimeMinutes: winner.runtime_minutes,
    mediaType: winner.media_type,
    primaryGenreKey: winner.primary_genre,
    currentMonth,
    mood: normalizedMood,
  });

  const item: TonightPickItem = {
    media,
    mood: normalizedMood,
    kickerZh: MOOD_KICKERS[normalizedMood].zh,
    kickerEn: MOOD_KICKERS[normalizedMood].en,
    reasonZh: reason.zh,
    reasonEn: reason.en,
    credits,
    poolCount: candidates.length,
  };

  return { item, availableMoods };
}

/**
 * Shared no-repeat random picker for GET /api/lists/random (no SQLite ORDER BY RANDOM()).
 */
export function pickRandomFromList(
  db: CineboxDb,
  opts: {
    userId: number;
    status?: string;
    collectionId?: number;
    genre?: string;
    maxRuntime?: number;
    excludeIds?: number[];
  }
): MediaCard | null {
  const uid = safeUserId(opts.userId);
  if (uid < 0) return null;
  const today = resolveCuratedDay();
  const params: (string | number)[] = [];
  let joinSql = '';
  const clauses: string[] = [RELEASED_SQL];
  params.push(today);

  if (opts.collectionId && Number.isFinite(opts.collectionId)) {
    joinSql = `JOIN userdata.collection_items ci ON ci.tmdb_id = m.tmdb_id AND ci.media_type = m.media_type
               JOIN userdata.collections col ON col.id = ci.collection_id`;
    clauses.push('ci.collection_id = ?', 'col.user_id = ?');
    params.push(opts.collectionId, uid);
  } else {
    joinSql = `JOIN userdata.user_states u ON u.user_id = ${uid} AND u.tmdb_id = m.tmdb_id AND u.media_type = m.media_type`;
    clauses.push('u.status = ?');
    params.push(opts.status || 'watchlist');
  }

  if (opts.genre && opts.genre !== 'all') {
    clauses.push('EXISTS (SELECT 1 FROM media_genres mg WHERE mg.media_id = m.id AND mg.genre_key = ?)');
    params.push(opts.genre);
  }
  if (opts.maxRuntime && Number.isFinite(opts.maxRuntime) && opts.maxRuntime > 0) {
    clauses.push('(m.runtime_minutes IS NULL OR m.runtime_minutes <= ?)');
    params.push(opts.maxRuntime);
  }

  const pool = db
    .prepare(
      `SELECT m.id
       FROM media_items m
       ${joinSql}
       WHERE ${clauses.join(' AND ')}
       ORDER BY m.effective_rating DESC, m.id ASC
       LIMIT 300`
    )
    .all(...params) as { id: number }[];

  const winner = pickExcluding(pool, opts.excludeIds ?? []);
  if (!winner) return null;

  const row = db
    .prepare(`${mediaSelectWithUser(uid)} WHERE m.id = ?`)
    .get(winner.id) as unknown as RawMediaRow | undefined;
  if (!row) return null;
  return hydrateMediaCards(db, [row])[0];
}
