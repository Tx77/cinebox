import {
  formatCeremonyOrdinal,
  getAwardCategoryMap,
  type AwardBody,
  type AwardShowcaseEntry,
  type AwardShowcaseWinner,
  type MediaType,
} from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { mediaUrlFromPath } from '../db/mapper.js';

const SHOWCASE_ORDER: readonly AwardBody[] = ['oscars', 'golden_globes', 'emmys'] as const;

interface StatsRow {
  total_records: number;
  min_n: number | null;
  max_n: number | null;
  min_y: number | null;
  max_y: number | null;
  ceremony_count: number;
}

interface CandidateCeremonyRow {
  ceremony_number: number;
  ceremony_year: number;
  status: string;
  winners_count: number;
  poster_winners: number;
  backdrop_winners: number;
}

interface WinnerRow {
  category_key: string;
  category_name_zh: string;
  category_group: string;
  media_type: MediaType;
  tmdb_id: number | null;
  film_title_zh: string | null;
  film_title_en: string | null;
  media_id: number | null;
  m_title_zh: string | null;
  m_title_original: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  blurhash: string | null;
  dominant_color: string | null;
}

const OSCAR_PRIORITY = [
  'best_picture',
  'best_director',
  'best_actor',
  'best_actress',
  'best_international_feature',
  'best_animated_feature',
  'best_supporting_actor',
  'best_supporting_actress',
];

const EMMY_PRIORITY = [
  'best_drama_series',
  'best_comedy_series',
  'best_limited_series',
  'best_drama_actor',
  'best_drama_actress',
  'best_comedy_actor',
  'best_comedy_actress',
  'best_limited_actor',
  'best_limited_actress',
];

const GLOBE_SLOTS: string[][] = [
  ['best_motion_picture_drama', 'best_motion_picture_musical_comedy'],
  ['best_tv_drama', 'best_tv_comedy', 'best_tv_limited'],
  [
    'best_motion_picture_musical_comedy',
    'best_motion_picture_drama',
    'best_director',
    'best_film_actress_drama',
    'best_film_actor_drama',
  ],
  [
    'best_tv_comedy',
    'best_tv_limited',
    'best_film_actress_drama',
    'best_film_actor_drama',
    'best_film_actor_comedy',
    'best_film_actress_comedy',
  ],
];

const GLOBE_FALLBACK_PRIORITY = [
  'best_motion_picture_drama',
  'best_motion_picture_musical_comedy',
  'best_tv_drama',
  'best_tv_comedy',
  'best_tv_limited',
  'best_director',
  'best_film_actor_drama',
  'best_film_actress_drama',
  'best_film_actor_comedy',
  'best_film_actress_comedy',
  'best_animated_feature',
];

function winnerKey(r: WinnerRow): string {
  if (r.media_id != null) return `m:${r.media_id}`;
  if (r.tmdb_id != null) return `t:${r.media_type}:${r.tmdb_id}`;
  return `n:${(r.film_title_en || r.film_title_zh || '').trim().toLowerCase()}`;
}

function resolveTitles(r: WinnerRow): { titleZh: string | null; titleOriginal: string } {
  const titleZh = r.m_title_zh || r.film_title_zh || null;
  const titleOriginal = r.m_title_original || r.film_title_en || r.film_title_zh || '—';
  return { titleZh, titleOriginal };
}

function toShowcaseWinner(body: AwardBody, r: WinnerRow): AwardShowcaseWinner {
  const def = getAwardCategoryMap(body).get(r.category_key);
  const { titleZh, titleOriginal } = resolveTitles(r);
  return {
    mediaId: r.media_id,
    tmdbId: r.tmdb_id,
    mediaType: r.media_type,
    titleZh,
    titleOriginal,
    posterUrl: mediaUrlFromPath(r.poster_path),
    blurhash: r.blurhash,
    dominantColor: r.dominant_color,
    categoryKey: r.category_key,
    categoryLabelZh: def?.nameZh ?? r.category_name_zh,
    categoryLabelEn: def?.nameEn ?? r.category_key,
  };
}

function pickByPriority(
  rows: WinnerRow[],
  priority: string[],
  used: Set<string>,
  requirePoster: boolean
): WinnerRow | null {
  for (const key of priority) {
    const hit = rows.find(
      (r) =>
        r.category_key === key &&
        !used.has(winnerKey(r)) &&
        (!requirePoster || Boolean(r.poster_path))
    );
    if (hit) return hit;
  }
  return null;
}

function selectFeaturedWinners(body: AwardBody, rows: WinnerRow[], limit = 4): AwardShowcaseWinner[] {
  const picked: WinnerRow[] = [];
  const used = new Set<string>();

  const push = (row: WinnerRow | null | undefined) => {
    if (!row || picked.length >= limit) return;
    const k = winnerKey(row);
    if (used.has(k)) return;
    used.add(k);
    picked.push(row);
  };

  if (body === 'golden_globes') {
    for (const slot of GLOBE_SLOTS) {
      if (picked.length >= limit) break;
      const withPoster = pickByPriority(rows, slot, used, true);
      if (withPoster) push(withPoster);
    }
    if (picked.length < limit) {
      for (const catKey of GLOBE_FALLBACK_PRIORITY) {
        if (picked.length >= limit) break;
        push(rows.find((r) => r.category_key === catKey && !used.has(winnerKey(r)) && Boolean(r.poster_path)));
      }
    }
    if (picked.length < limit) {
      for (const r of rows) {
        if (picked.length >= limit) break;
        if (r.poster_path) push(r);
      }
    }
    if (picked.length < limit) {
      for (const slot of GLOBE_SLOTS) {
        if (picked.length >= limit) break;
        push(pickByPriority(rows, slot, used, false));
      }
    }
  } else {
    const priority = body === 'oscars' ? OSCAR_PRIORITY : EMMY_PRIORITY;
    for (const catKey of priority) {
      if (picked.length >= limit) break;
      push(rows.find((r) => r.category_key === catKey && !used.has(winnerKey(r)) && Boolean(r.poster_path)));
    }
    if (picked.length < limit) {
      for (const r of rows) {
        if (picked.length >= limit) break;
        if (r.poster_path) push(r);
      }
    }
    if (picked.length < limit) {
      for (const catKey of priority) {
        if (picked.length >= limit) break;
        push(rows.find((r) => r.category_key === catKey && !used.has(winnerKey(r))));
      }
    }
  }

  // Final backfill if still under limit
  if (picked.length < limit) {
    for (const r of rows) {
      if (picked.length >= limit) break;
      push(r);
    }
  }

  return picked.map((r) => toShowcaseWinner(body, r));
}

function pickBestHeroRow(body: AwardBody, rows: WinnerRow[]): WinnerRow | null {
  const heroPriority =
    body === 'oscars'
      ? ['best_picture', 'best_director']
      : body === 'golden_globes'
        ? ['best_motion_picture_drama', 'best_motion_picture_musical_comedy', 'best_tv_drama']
        : ['best_drama_series', 'best_comedy_series', 'best_limited_series'];

  for (const key of heroPriority) {
    const hit = rows.find((r) => r.category_key === key && Boolean(r.backdrop_path));
    if (hit) return hit;
  }
  return rows.find((r) => Boolean(r.backdrop_path)) ?? rows[0] ?? null;
}

function countGlobeOscarOverlap(db: CineboxDb, year: number): number {
  const row = db
    .prepare(
      `SELECT COUNT(DISTINCT gg.tmdb_id) AS cnt
       FROM media_awards gg
       JOIN media_awards osc
         ON osc.award_body = 'oscars'
        AND osc.ceremony_year = gg.ceremony_year
        AND osc.media_type = 'movie'
        AND osc.tmdb_id = gg.tmdb_id
        AND osc.is_winner = 1
       WHERE gg.award_body = 'golden_globes'
         AND gg.ceremony_year = ?
         AND gg.media_type = 'movie'
         AND gg.tmdb_id IS NOT NULL
         AND gg.is_winner = 1`
    )
    .get(year) as { cnt: number };
  return Number(row?.cnt || 0);
}

function loadWatchedAwardCounts(db: CineboxDb, userId: number): Map<AwardBody, number> {
  const rows = db
    .prepare(
      `SELECT ma.award_body AS body, COUNT(DISTINCT ma.tmdb_id || ':' || ma.media_type) AS cnt
       FROM media_awards ma
       JOIN userdata.user_states u
         ON u.user_id = ? AND u.tmdb_id = ma.tmdb_id AND u.media_type = ma.media_type AND u.status = 'watched'
       WHERE ma.tmdb_id IS NOT NULL AND ma.is_winner = 1
       GROUP BY ma.award_body`
    )
    .all(userId) as { body: AwardBody; cnt: number }[];
  const map = new Map<AwardBody, number>();
  for (const r of rows) {
    map.set(r.body, Number(r.cnt || 0));
  }
  return map;
}

/**
 * Shared aggregator returning compact preview cards for all available award bodies
 * (oscars -> golden_globes -> emmys). Reused by both /api/discover and /api/home.
 */
export function buildAwardsShowcase(
  db: CineboxDb,
  opts: { readOnly?: boolean; userId?: number | null } = {}
): AwardShowcaseEntry[] {
  const out: AwardShowcaseEntry[] = [];
  const uid = opts.userId && Number.isSafeInteger(opts.userId) && opts.userId > 0 ? opts.userId : null;
  const watchedCounts = uid ? loadWatchedAwardCounts(db, uid) : null;

  for (const body of SHOWCASE_ORDER) {
    const stats = db
      .prepare(
        `SELECT
           COUNT(*) AS total_records,
           MIN(ceremony_number) AS min_n,
           MAX(ceremony_number) AS max_n,
           MIN(ceremony_year) AS min_y,
           MAX(ceremony_year) AS max_y,
           COUNT(DISTINCT ceremony_year) AS ceremony_count
         FROM media_awards
         WHERE award_body = ?`
      )
      .get(body) as unknown as StatsRow;

    const totalRecords = Number(stats?.total_records || 0);
    if (totalRecords === 0 || stats.min_n == null || stats.max_n == null || stats.min_y == null || stats.max_y == null) {
      continue;
    }

    const candidates = db
      .prepare(
        `SELECT
           c.ceremony_number,
           c.ceremony_year,
           c.status,
           (SELECT COUNT(*) FROM media_awards ma
            WHERE ma.award_body = c.award_body AND ma.ceremony_year = c.ceremony_year AND ma.is_winner = 1) AS winners_count,
           (SELECT COUNT(DISTINCT COALESCE(CAST(ma.tmdb_id AS TEXT), ma.film_title_en))
            FROM media_awards ma
            JOIN media_items m ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
            WHERE ma.award_body = c.award_body AND ma.ceremony_year = c.ceremony_year
              AND ma.is_winner = 1 AND m.poster_path IS NOT NULL) AS poster_winners,
           (SELECT COUNT(*)
            FROM media_awards ma
            JOIN media_items m ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
            WHERE ma.award_body = c.award_body AND ma.ceremony_year = c.ceremony_year
              AND ma.is_winner = 1 AND m.backdrop_path IS NOT NULL) AS backdrop_winners
         FROM award_ceremonies c
         WHERE c.award_body = ?
         ORDER BY c.ceremony_year DESC
         LIMIT 6`
      )
      .all(body) as unknown as CandidateCeremonyRow[];

    const chosen =
      candidates.find(
        (c) => c.status === 'finalized' && c.poster_winners >= 3 && c.backdrop_winners >= 1
      ) ??
      candidates.find((c) => c.winners_count > 0 && c.backdrop_winners >= 1) ??
      candidates.find((c) => c.winners_count > 0) ??
      null;

    if (!chosen) continue;

    const winnerRows = db
      .prepare(
        `SELECT
           ma.category_key,
           ma.category_name_zh,
           ma.category_group,
           ma.media_type,
           ma.tmdb_id,
           ma.film_title_zh,
           ma.film_title_en,
           m.id AS media_id,
           m.title_zh AS m_title_zh,
           m.title_original AS m_title_original,
           m.poster_path,
           m.backdrop_path,
           m.blurhash,
           m.dominant_color
         FROM media_awards ma
         LEFT JOIN media_items m ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
         WHERE ma.award_body = ? AND ma.ceremony_year = ? AND ma.is_winner = 1
         ORDER BY ma.id ASC`
      )
      .all(body, chosen.ceremony_year) as unknown as WinnerRow[];

    if (winnerRows.length === 0) continue;

    const heroRow = pickBestHeroRow(body, winnerRows);
    const featuredWinners = selectFeaturedWinners(body, winnerRows, 4);

    const primaryTopRow =
      body === 'oscars'
        ? winnerRows.find((r) => r.category_key === 'best_picture') ?? heroRow
        : body === 'golden_globes'
          ? winnerRows.find((r) => r.category_key === 'best_motion_picture_drama') ??
            winnerRows.find((r) => r.category_key === 'best_motion_picture_musical_comedy') ??
            heroRow
          : winnerRows.find((r) => r.category_key === 'best_drama_series') ?? heroRow;

    const secondaryTopRow =
      body === 'golden_globes'
        ? winnerRows.find((r) => r.category_key === 'best_tv_drama') ??
          winnerRows.find((r) => r.category_key === 'best_tv_comedy') ??
          winnerRows.find((r) => r.category_key === 'best_tv_limited') ??
          null
        : null;

    const primaryTitles = primaryTopRow ? resolveTitles(primaryTopRow) : null;
    const secondaryTitles = secondaryTopRow ? resolveTitles(secondaryTopRow) : null;

    const minN = Number(stats.min_n);
    const maxN = Number(stats.max_n);
    const ceremonyCount = Number(stats.ceremony_count);

    let ceremonyRangeLabelZh: string;
    let ceremonyRangeLabelEn: string;
    let headlineZh: string;
    let headlineEn: string;

    if (body === 'oscars') {
      ceremonyRangeLabelZh = `第 ${minN}–${maxN} 届 · 电影`;
      ceremonyRangeLabelEn = `${formatCeremonyOrdinal(minN)}–${formatCeremonyOrdinal(maxN)} · Film`;
      const topZh = primaryTitles?.titleZh || primaryTitles?.titleOriginal || '';
      const topEn = primaryTitles?.titleOriginal || topZh;
      headlineZh = topZh
        ? `最佳影片《${topZh}》领衔 · ${ceremonyCount} 届媒体与观众口碑档案`
        : `${ceremonyCount} 届奥斯卡最佳影片与口碑分歧档案`;
      headlineEn = topEn
        ? `Best Picture "${topEn}" · ${ceremonyCount}-year critics & audience archive`
        : `${ceremonyCount}-year Academy Awards archive`;
    } else if (body === 'golden_globes') {
      ceremonyRangeLabelZh = `第 ${minN}–${maxN} 届 · 影剧双线`;
      ceremonyRangeLabelEn = `${formatCeremonyOrdinal(minN)}–${formatCeremonyOrdinal(maxN)} · Film & TV`;
      const overlapCount = countGlobeOscarOverlap(db, chosen.ceremony_year);
      if (overlapCount > 0) {
        headlineZh = `影剧双线并进 · ${overlapCount} 部赢家同年获奥斯卡`;
        headlineEn = `Film & TV dual stage · ${overlapCount} winners also won Oscars`;
      } else {
        headlineZh = '电影与剧集双线荣誉 · 颁奖季前哨档案';
        headlineEn = 'Film & television dual honors · Season bellwether archive';
      }
    } else {
      ceremonyRangeLabelZh = `第 ${minN}–${maxN} 届 · 剧集`;
      ceremonyRangeLabelEn = `${formatCeremonyOrdinal(minN)}–${formatCeremonyOrdinal(maxN)} · Television`;
      headlineZh = `剧情、喜剧与限定剧电视网格局 · ${totalRecords.toLocaleString('en-US')} 条典藏档案`;
      headlineEn = `Drama, Comedy & Limited series landscape · ${totalRecords.toLocaleString('en-US')} archive records`;
    }

    const entry: AwardShowcaseEntry = {
      body,
      ceremonyRangeLabelZh,
      ceremonyRangeLabelEn,
      ceremonyCount,
      minYear: Number(stats.min_y),
      maxYear: Number(stats.max_y),
      latestCeremonyNumber: Number(chosen.ceremony_number),
      latestYear: Number(chosen.ceremony_year),
      totalRecords,
      topWinnerTitleZh: primaryTitles?.titleZh ?? null,
      topWinnerTitleEn: primaryTitles?.titleOriginal ?? null,
      secondaryTopTitleZh: secondaryTitles?.titleZh ?? null,
      secondaryTopTitleEn: secondaryTitles?.titleOriginal ?? null,
      headlineZh,
      headlineEn,
      heroBackdropUrl: mediaUrlFromPath(heroRow?.backdrop_path ?? null),
      heroBlurhash: heroRow?.blurhash ?? null,
      heroDominantColor: heroRow?.dominant_color ?? null,
      featuredWinners,
    };
    if (watchedCounts) {
      entry.watchedCount = watchedCounts.get(body) ?? 0;
    }
    out.push(entry);
  }

  return out;
}
