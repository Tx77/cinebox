import { Hono } from 'hono';
import {
  AWARD_BODIES,
  GOLDEN_GLOBE_CATEGORY_MAP,
  getAwardBodyMeta,
  getAwardCategoryMap,
  getDefaultMediaTypeForAward,
  isTopAwardCategory,
  parseAwardBody,
  type AwardBody,
  type AwardCeremonyDetail,
  type AwardCeremonySummary,
  type AwardChronicleItem,
  type AwardChronicleResponse,
  type AwardCollectionCover,
  type AwardCollectionDetail,
  type AwardCollectionItem,
  type AwardCuratedTagKey,
  type AwardFilmDossier,
  type AwardFilmQueueItem,
  type AwardHighlights,
  type AwardHonorCard,
  type AwardNominationItem,
  type AwardPersonArc,
  type AwardPersonArcNode,
  type AwardYearCollectionCard,
  type EmmyTrackKey,
  type GlobeTrackKey,
  type MediaAwardBadge,
  type MediaVideo,
  type PersonAwardSummary,
  type RatingsBundle,
  type UserStateInfo,
  type UserStatus,
} from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { mediaUrlFromPath, safeJsonArray, safeUserId } from '../db/mapper.js';
import { classifyAwardFilmTags, normalizeAwardText } from '../services/awards-seed.js';
import { getCurrentUserId } from './auth.js';

interface JoinedAwardRow {
  id: number;
  award_body: AwardBody;
  ceremony_year: number;
  ceremony_number: number;
  category_key: string;
  category_name_zh: string;
  category_group: 'top' | 'acting_directing' | 'feature' | 'craft';
  is_winner: number;
  tmdb_id: number | null;
  media_type: 'movie' | 'tv';
  imdb_id: string | null;
  film_title_zh: string | null;
  film_title_en: string | null;
  person_tmdb_id: number | null;
  recipient_name: string | null;
  character_or_note: string | null;
  track: string | null;
  network: string | null;
  season_number: number | null;
  media_id: number | null;
  m_title_zh: string | null;
  m_title_original: string | null;
  release_year: number | null;
  runtime_minutes: number | null;
  origin_country: string | null;
  original_language: string | null;
  studios_json: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  blurhash: string | null;
  dominant_color: string | null;
  rating_tmdb: number | null;
  rating_imdb: number | null;
  imdb_votes: number | null;
  rating_rt: number | null;
  rating_rt_audience: number | null;
  rating_mc: number | null;
  rating_letterboxd: number | null;
  rating_douban: number | null;
  user_status: UserStatus | null;
  user_personal_rating: number | null;
  user_note: string | null;
  user_watched_at: string | null;
  user_updated_at: string | null;
  person_id: number | null;
  p_name_zh: string | null;
  p_name_original: string | null;
  p_profile_path: string | null;
}

function awardJoinSql(userId?: number | null): string {
  const uid = safeUserId(userId);
  const userSelect =
    uid > 0
      ? `u.status AS user_status, u.personal_rating AS user_personal_rating,
         u.note AS user_note, u.watched_at AS user_watched_at, u.updated_at AS user_updated_at,`
      : `NULL AS user_status, NULL AS user_personal_rating,
         NULL AS user_note, NULL AS user_watched_at, NULL AS user_updated_at,`;
  const userJoin =
    uid > 0
      ? `LEFT JOIN userdata.user_states u ON u.user_id = ${uid} AND u.tmdb_id = ma.tmdb_id AND u.media_type = ma.media_type`
      : '';
  return `
  SELECT ma.id, ma.award_body, ma.ceremony_year, ma.ceremony_number,
         ma.category_key, ma.category_name_zh, ma.category_group,
         ma.is_winner, ma.tmdb_id, ma.media_type, ma.imdb_id,
         ma.film_title_zh, ma.film_title_en, ma.person_tmdb_id,
         ma.recipient_name, ma.character_or_note,
         ma.track, ma.network, ma.season_number,
         m.id AS media_id, m.title_zh AS m_title_zh, m.title_original AS m_title_original,
         m.release_year, m.runtime_minutes, m.origin_country, m.original_language,
         m.studios_json, m.poster_path, m.backdrop_path, m.blurhash, m.dominant_color,
         m.rating_tmdb, m.rating_imdb, m.imdb_votes, m.rating_rt, m.rating_rt_audience,
         m.rating_mc, m.rating_letterboxd, m.rating_douban,
         ${userSelect}
         p.id AS person_id, p.name_zh AS p_name_zh, p.name_original AS p_name_original,
         p.profile_path AS p_profile_path
  FROM media_awards ma
  LEFT JOIN media_items m ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
  ${userJoin}
  LEFT JOIN people p ON p.tmdb_person_id = ma.person_tmdb_id
`;
}

function parseHighlights(raw: string | null | undefined): AwardHighlights | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AwardHighlights;
  } catch {
    return null;
  }
}

function buildRatings(r: JoinedAwardRow): RatingsBundle | null {
  if (!r.media_id) return null;
  const bundle: RatingsBundle = {
    tmdb: r.rating_tmdb,
    imdb: r.rating_imdb,
    imdbVotes: r.imdb_votes,
    rt: r.rating_rt,
    rtAudience: r.rating_rt_audience,
    mc: r.rating_mc,
    letterboxd: r.rating_letterboxd,
    douban: r.rating_douban,
  };
  return bundle;
}

function buildUserState(r: JoinedAwardRow): UserStateInfo | null {
  if (!r.user_status) return null;
  return {
    status: r.user_status,
    personalRating: r.user_personal_rating,
    note: r.user_note,
    watchedAt: r.user_watched_at ?? null,
    updatedAt: r.user_updated_at ?? new Date().toISOString(),
  };
}

function filmGroupKey(r: {
  tmdb_id: number | null;
  media_type: 'movie' | 'tv';
  imdb_id: string | null;
  film_title_en: string | null;
  film_title_zh: string | null;
}): string {
  if (r.tmdb_id) return `t:${r.media_type}:${r.tmdb_id}`;
  if (r.imdb_id) return `i:${r.imdb_id.toLowerCase()}`;
  return `n:${normalizeAwardText(r.film_title_en || r.film_title_zh || 'unknown')}`;
}

function getCategoryOrder(body: AwardBody, key: string): number {
  return getAwardCategoryMap(body).get(key)?.order ?? 99;
}

function getCategoryNameEn(body: AwardBody, key: string): string {
  return getAwardCategoryMap(body).get(key)?.nameEn ?? key;
}

function loadTrailerMap(db: CineboxDb, mediaIds: number[]): Map<number, string> {
  const map = new Map<number, string>();
  if (mediaIds.length === 0) return map;
  const unique = [...new Set(mediaIds)];
  const ph = unique.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT media_id, youtube_key FROM media_videos
       WHERE media_id IN (${ph})
       ORDER BY CASE video_type WHEN 'Trailer' THEN 0 WHEN 'Teaser' THEN 1 ELSE 2 END, id ASC`
    )
    .all(...unique) as { media_id: number; youtube_key: string }[];
  for (const r of rows) {
    if (!map.has(r.media_id)) map.set(r.media_id, r.youtube_key);
  }
  return map;
}

function loadDirectorMap(db: CineboxDb, mediaIds: number[]): Map<number, string> {
  const map = new Map<number, string>();
  if (mediaIds.length === 0) return map;
  const unique = [...new Set(mediaIds)];
  const ph = unique.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT mc.media_id, p.name_zh, p.name_original
       FROM media_credits mc
       JOIN people p ON p.id = mc.person_id
       WHERE mc.media_id IN (${ph}) AND mc.role_type = 'director'
       ORDER BY mc.display_order ASC`
    )
    .all(...unique) as { media_id: number; name_zh: string | null; name_original: string }[];
  for (const r of rows) {
    if (!map.has(r.media_id)) map.set(r.media_id, r.name_zh || r.name_original);
  }
  return map;
}

function loadFilmNotesMap(db: CineboxDb, awardBody: AwardBody, year: number): Map<string, string> {
  const rows = db
    .prepare(
      `SELECT tmdb_id, media_type, citation_zh FROM award_film_notes
       WHERE award_body = ? AND ceremony_year = ? AND citation_zh IS NOT NULL`
    )
    .all(awardBody, year) as { tmdb_id: number; media_type: string; citation_zh: string }[];
  const map = new Map<string, string>();
  for (const r of rows) map.set(`${r.media_type}:${r.tmdb_id}`, r.citation_zh);
  return map;
}

interface TvSeasonBrief {
  seasonNumber: number;
  airDate: string | null;
}

function loadTvSeasonsMap(db: CineboxDb, mediaIds: number[]): Map<number, TvSeasonBrief[]> {
  const map = new Map<number, TvSeasonBrief[]>();
  if (mediaIds.length === 0) return map;
  const unique = [...new Set(mediaIds)];
  const ph = unique.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT media_id, season_number, air_date
       FROM tv_seasons
       WHERE media_id IN (${ph}) AND season_number > 0
       ORDER BY media_id ASC, season_number ASC`
    )
    .all(...unique) as { media_id: number; season_number: number; air_date: string | null }[];
  for (const r of rows) {
    const arr = map.get(r.media_id);
    const entry = { seasonNumber: r.season_number, airDate: r.air_date };
    if (arr) arr.push(entry);
    else map.set(r.media_id, [entry]);
  }
  return map;
}

function parseAirYear(airDate: string | null | undefined): number | null {
  if (!airDate || airDate.length < 4) return null;
  const y = Number(airDate.slice(0, 4));
  return Number.isFinite(y) && y >= 1900 && y <= 2100 ? y : null;
}

/**
 * Resolve the competing Emmy season & premiere year for a ceremony year using TMDB `tv_seasons`.
 * Official Primetime Emmy eligibility window: June 1 of (year - 1) through May 31 of year.
 */
function resolveEmmySeasonForYear(
  seasons: TvSeasonBrief[],
  ceremonyYear: number,
  explicitSeasonNumber?: number | null
): { seasonNumber: number; airYear: number | null } | null {
  if (explicitSeasonNumber != null) {
    const exact = seasons.find((s) => s.seasonNumber === explicitSeasonNumber);
    return {
      seasonNumber: explicitSeasonNumber,
      airYear: exact ? parseAirYear(exact.airDate) : null,
    };
  }
  if (seasons.length === 0) return null;

  const dated = seasons.filter((s) => Boolean(s.airDate && /^\d{4}-\d{2}-\d{2}/.test(s.airDate)));
  if (dated.length === 0) return null;

  const winStart = `${ceremonyYear - 1}-06-01`;
  const winEnd = `${ceremonyYear}-05-31`;
  const inWindow = dated.filter((s) => s.airDate! >= winStart && s.airDate! <= winEnd);
  if (inWindow.length > 0) {
    const pick = inWindow[inWindow.length - 1];
    return { seasonNumber: pick.seasonNumber, airYear: parseAirYear(pick.airDate) };
  }

  // Hanging-episode fallback: season premiered Mar 1 – May 31 of (year - 1)
  const hangStart = `${ceremonyYear - 1}-03-01`;
  const hanging = dated.filter((s) => s.airDate! >= hangStart && s.airDate! < winStart);
  if (hanging.length > 0) {
    const pick = hanging[hanging.length - 1];
    return { seasonNumber: pick.seasonNumber, airYear: parseAirYear(pick.airDate) };
  }

  // Split final-season fallback (e.g. Breaking Bad S5 Part 2): latest season aired in [(year-2)-06-01, (year-1)-02-28]
  const lastDated = dated[dated.length - 1];
  const splitStart = `${ceremonyYear - 2}-06-01`;
  const splitEnd = `${ceremonyYear - 1}-02-28`;
  if (lastDated.airDate! >= splitStart && lastDated.airDate! <= splitEnd) {
    return { seasonNumber: lastDated.seasonNumber, airYear: parseAirYear(lastDated.airDate) };
  }

  // Single-season limited series fallback within [ceremonyYear - 1, ceremonyYear]
  if (seasons.length === 1) {
    const sy = parseAirYear(lastDated.airDate);
    if (sy != null && sy >= ceremonyYear - 1 && sy <= ceremonyYear) {
      return { seasonNumber: lastDated.seasonNumber, airYear: sy };
    }
  }

  return null;
}

function aggregateFilmsForCeremony(
  db: CineboxDb,
  awardBody: AwardBody,
  year: number,
  rows: JoinedAwardRow[],
  highlights: AwardHighlights | null
): AwardFilmQueueItem[] {
  const mediaIds = rows.map((r) => r.media_id).filter((id): id is number => id !== null);
  const trailerMap = loadTrailerMap(db, mediaIds);
  const directorMap = loadDirectorMap(db, mediaIds);
  const notesMap = loadFilmNotesMap(db, awardBody, year);
  const seasonsMap = awardBody === 'emmys' ? loadTvSeasonsMap(db, mediaIds) : null;

  const grouped = new Map<string, JoinedAwardRow[]>();
  for (const r of rows) {
    const k = filmGroupKey(r);
    const arr = grouped.get(k);
    if (arr) arr.push(r);
    else grouped.set(k, [r]);
  }

  let histTrackByTmdb: Map<number, string> | null = null;
  let histTrackByTitle: Map<string, string> | null = null;
  if (awardBody === 'emmys') {
    let needsBackfill = false;
    for (const group of grouped.values()) {
      if (!group.some((r) => Boolean(r.track))) {
        needsBackfill = true;
        break;
      }
    }
    if (needsBackfill) {
      histTrackByTmdb = new Map<number, string>();
      histTrackByTitle = new Map<string, string>();
      const histRows = db
        .prepare(
          `SELECT tmdb_id, film_title_en, film_title_zh, track
           FROM media_awards
           WHERE award_body = 'emmys' AND track IS NOT NULL
           ORDER BY CASE category_group WHEN 'top' THEN 0 WHEN 'acting_directing' THEN 1 ELSE 2 END,
                    ceremony_year DESC`
        )
        .all() as {
        tmdb_id: number | null;
        film_title_en: string | null;
        film_title_zh: string | null;
        track: string;
      }[];
      for (const hr of histRows) {
        if (hr.tmdb_id && !histTrackByTmdb.has(hr.tmdb_id)) {
          histTrackByTmdb.set(hr.tmdb_id, hr.track);
        }
        const enKey = normalizeAwardText(hr.film_title_en);
        if (enKey && !histTrackByTitle.has(enKey)) {
          histTrackByTitle.set(enKey, hr.track);
        }
        const zhKey = normalizeAwardText(hr.film_title_zh);
        if (zhKey && !histTrackByTitle.has(zhKey)) {
          histTrackByTitle.set(zhKey, hr.track);
        }
      }
    }
  }

  const out: AwardFilmQueueItem[] = [];
  for (const group of grouped.values()) {
    const rep = group.find((r) => r.media_id !== null) ?? group[0];
    // Sort category results: winners first, then by canonical category order
    const sorted = [...group].sort((a, b) => {
      if (a.is_winner !== b.is_winner) return b.is_winner - a.is_winner;
      return getCategoryOrder(awardBody, a.category_key) - getCategoryOrder(awardBody, b.category_key);
    });
    const wins = sorted.filter((r) => r.is_winner === 1);
    const isBestPictureWinner = wins.some((r) => isTopAwardCategory(awardBody, r.category_key));
    const wonInternationalFeature = wins.some((r) => r.category_key === 'best_international_feature');
    const directorAwardRow = group.find(
      (r) =>
        r.category_key === 'best_director' ||
        r.category_key === 'best_drama_directing' ||
        r.category_key === 'best_comedy_directing' ||
        r.category_key === 'best_limited_directing'
    );
    const directorName =
      (rep.media_id ? directorMap.get(rep.media_id) : undefined) ??
      directorAwardRow?.p_name_zh ??
      directorAwardRow?.recipient_name ??
      null;
    const trackRow =
      group.find((r) => r.track && r.category_group === 'top') ??
      group.find((r) => r.track && r.category_group === 'acting_directing') ??
      group.find((r) => Boolean(r.track));
    const resolvedTrack =
      trackRow?.track ??
      (histTrackByTmdb && rep.tmdb_id ? histTrackByTmdb.get(rep.tmdb_id) : undefined) ??
      (histTrackByTitle
        ? histTrackByTitle.get(normalizeAwardText(rep.film_title_en)) ??
          histTrackByTitle.get(normalizeAwardText(rep.film_title_zh))
        : undefined) ??
      null;
    const resolvedNetwork =
      group.find((r) => r.network && r.category_group === 'top')?.network ??
      group.find((r) => Boolean(r.network))?.network ??
      null;
    const studios = safeJsonArray(rep.studios_json);
    const isBiggestSnub = Boolean(
      highlights?.biggestSnub &&
        ((rep.tmdb_id && highlights.biggestSnub.tmdbId === rep.tmdb_id) ||
          (!rep.tmdb_id &&
            normalizeAwardText(highlights.biggestSnub.titleEn) === normalizeAwardText(rep.film_title_en)))
    );
    const curatedTags = classifyAwardFilmTags({
      winsCount: wins.length,
      nominationsCount: sorted.length,
      isBiggestSnub,
      originalLanguage: rep.original_language,
      studios,
      isBestPictureWinner,
      wonInternationalFeature,
    });

    const citationZh =
      rep.tmdb_id ? notesMap.get(`${rep.media_type}:${rep.tmdb_id}`) ?? null : null;

    const explicitSeason =
      group.find((r) => r.season_number != null)?.season_number ?? null;
    const seasonMatch =
      awardBody === 'emmys'
        ? resolveEmmySeasonForYear(
            (rep.media_id && seasonsMap?.get(rep.media_id)) || [],
            year,
            explicitSeason
          )
        : null;

    out.push({
      tmdbId: rep.tmdb_id,
      mediaId: rep.media_id,
      mediaType: rep.media_type,
      imdbId: rep.imdb_id,
      titleZh: rep.m_title_zh || rep.film_title_zh,
      titleOriginal: rep.m_title_original || rep.film_title_en || rep.film_title_zh || 'Unknown',
      releaseYear: rep.release_year,
      runtimeMinutes: rep.runtime_minutes,
      originCountry: rep.origin_country,
      originalLanguage: rep.original_language,
      directorName,
      studios,
      posterUrl: mediaUrlFromPath(rep.poster_path),
      backdropUrl: mediaUrlFromPath(rep.backdrop_path),
      blurhash: rep.blurhash,
      dominantColor: rep.dominant_color,
      primaryTrailerKey: rep.media_id ? trailerMap.get(rep.media_id) ?? null : null,
      ratings: buildRatings(rep),
      userState: buildUserState(rep),
      winsCount: wins.length,
      nominationsCount: sorted.length,
      isBestPictureWinner,
      citationZh,
      slits: sorted.map((r) => ({
        categoryKey: r.category_key,
        categoryNameZh: r.category_name_zh,
        categoryNameEn: getCategoryNameEn(awardBody, r.category_key),
        isWinner: r.is_winner === 1,
        recipientName: r.p_name_zh || r.recipient_name,
      })),
      wonCategories: wins.map((w) => w.category_name_zh),
      curatedTags,
      track: resolvedTrack,
      network: resolvedNetwork,
      ...(awardBody === 'emmys'
        ? {
            seasonNumber: seasonMatch?.seasonNumber ?? null,
            seasonAirYear: seasonMatch?.airYear ?? null,
          }
        : {}),
    });
  }

  return out.sort((a, b) => {
    if (a.isBestPictureWinner !== b.isBestPictureWinner) return a.isBestPictureWinner ? -1 : 1;
    if (a.winsCount !== b.winsCount) return b.winsCount - a.winsCount;
    if (a.nominationsCount !== b.nominationsCount) return b.nominationsCount - a.nominationsCount;
    return a.titleOriginal.localeCompare(b.titleOriginal);
  });
}

function toHonorCard(r: JoinedAwardRow): AwardHonorCard {
  return {
    categoryKey: r.category_key,
    categoryNameZh: r.category_name_zh,
    categoryNameEn: getCategoryNameEn(r.award_body, r.category_key),
    categoryGroup: r.category_group,
    mediaType: r.media_type,
    tmdbId: r.tmdb_id,
    mediaId: r.media_id,
    filmTitleZh: r.m_title_zh || r.film_title_zh,
    filmTitleEn: r.m_title_original || r.film_title_en,
    filmBackdropUrl: mediaUrlFromPath(r.backdrop_path),
    filmBlurhash: r.blurhash,
    filmDominantColor: r.dominant_color,
    recipientName: r.p_name_zh || r.recipient_name || r.p_name_original,
    personTmdbId: r.person_tmdb_id,
    personId: r.person_id,
    personProfileUrl: mediaUrlFromPath(r.p_profile_path),
    characterOrNote: r.character_or_note,
    track: r.track ?? null,
  };
}

/**
 * Helper for DetailPage: concise Oscar/Award badges for a specific media item.
 */
export function getMediaAwardBadges(
  db: CineboxDb,
  tmdbId: number,
  mediaType: 'movie' | 'tv'
): MediaAwardBadge[] {
  const rows = db
    .prepare(
      `SELECT award_body, ceremony_year, ceremony_number, category_key, category_name_zh, is_winner
       FROM media_awards
       WHERE tmdb_id = ? AND media_type = ?
       ORDER BY ceremony_year DESC, is_winner DESC`
    )
    .all(tmdbId, mediaType) as {
    award_body: AwardBody;
    ceremony_year: number;
    ceremony_number: number;
    category_key: string;
    category_name_zh: string;
    is_winner: number;
  }[];
  if (rows.length === 0) return [];

  const grouped = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = `${r.award_body}:${r.ceremony_year}`;
    const arr = grouped.get(k);
    if (arr) arr.push(r);
    else grouped.set(k, [r]);
  }

  return [...grouped.values()].map((list) => {
    const first = list[0];
    const wins = list.filter((x) => x.is_winner === 1);
    const isTopWinner = wins.some((x) => isTopAwardCategory(first.award_body, x.category_key));
    return {
      awardBody: first.award_body,
      ceremonyYear: first.ceremony_year,
      ceremonyNumber: first.ceremony_number,
      tmdbId,
      mediaType,
      winsCount: wins.length,
      nominationsCount: list.length,
      isBestPictureWinner: isTopWinner,
      isTopWinner,
      topCategoriesZh: (wins.length > 0 ? wins : list)
        .slice(0, 3)
        .map((x) => x.category_name_zh),
    };
  });
}

/**
 * Helper for PersonDetailPage: multi-award career summaries grouped by award body.
 */
export function getPersonAwardSummaries(
  db: CineboxDb,
  tmdbPersonId: number
): PersonAwardSummary[] {
  const rows = db
    .prepare(
      `SELECT ma.award_body, ma.ceremony_year, ma.ceremony_number, ma.category_key, ma.category_name_zh,
              ma.is_winner, ma.tmdb_id, ma.film_title_zh, ma.film_title_en,
              m.title_zh AS m_title_zh, m.title_original AS m_title_en
       FROM media_awards ma
       LEFT JOIN media_items m ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
       WHERE ma.person_tmdb_id = ?
       ORDER BY ma.is_winner DESC, ma.ceremony_year DESC`
    )
    .all(tmdbPersonId) as {
    award_body: AwardBody;
    ceremony_year: number;
    ceremony_number: number;
    category_key: string;
    category_name_zh: string;
    is_winner: number;
    tmdb_id: number | null;
    film_title_zh: string | null;
    film_title_en: string | null;
    m_title_zh: string | null;
    m_title_en: string | null;
  }[];

  if (rows.length === 0) return [];

  const grouped = new Map<AwardBody, typeof rows>();
  for (const r of rows) {
    const arr = grouped.get(r.award_body);
    if (arr) arr.push(r);
    else grouped.set(r.award_body, [r]);
  }

  return AWARD_BODIES.filter((b) => grouped.has(b)).map((body) => {
    const list = grouped.get(body)!;
    const totalWins = list.filter((r) => r.is_winner === 1).length;
    return {
      awardBody: body,
      totalWins,
      totalNominations: list.length,
      highlights: list.slice(0, 8).map((r) => ({
        ceremonyYear: r.ceremony_year,
        ceremonyNumber: r.ceremony_number,
        categoryNameZh: r.category_name_zh,
        categoryNameEn: getCategoryNameEn(body, r.category_key),
        isWinner: r.is_winner === 1,
        tmdbId: r.tmdb_id,
        filmTitleZh: r.m_title_zh || r.film_title_zh,
        filmTitleEn: r.m_title_en || r.film_title_en,
      })),
    };
  });
}

/**
 * Backward-compatible helper returning the primary award summary (preferring Oscars).
 */
export function getPersonAwardSummary(
  db: CineboxDb,
  tmdbPersonId: number
): PersonAwardSummary | null {
  return getPersonAwardSummaries(db, tmdbPersonId)[0] ?? null;
}

export function createAwardsRoutes(db: CineboxDb): Hono {
  const app = new Hono();

  // 1. GET /api/awards/ceremonies?body=oscars
  app.get('/awards/ceremonies', (c) => {
    const body = parseAwardBody(c.req.query('body'));
    const ceremonies = db
      .prepare(
        `SELECT award_body, ceremony_number, ceremony_year, ceremony_date, status, editorial_tagline, highlights_json
         FROM award_ceremonies
         WHERE award_body = ?
         ORDER BY ceremony_year DESC`
      )
      .all(body) as {
      award_body: AwardBody;
      ceremony_number: number;
      ceremony_year: number;
      ceremony_date: string | null;
      status: 'upcoming' | 'partial' | 'finalized';
      editorial_tagline: string | null;
      highlights_json: string | null;
    }[];

    const statRows = db
      .prepare(
        `SELECT ma.ceremony_year,
                COUNT(*) AS total_noms,
                COUNT(DISTINCT CASE WHEN ma.is_winner = 1 THEN COALESCE('t:' || ma.media_type || ':' || ma.tmdb_id, 'i:' || ma.imdb_id, 'n:' || ma.film_title_en) END) AS won_films,
                COUNT(DISTINCT m.id) AS in_lib
         FROM media_awards ma
         LEFT JOIN media_items m ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
         WHERE ma.award_body = ?
         GROUP BY ma.ceremony_year`
      )
      .all(body) as { ceremony_year: number; total_noms: number; won_films: number; in_lib: number }[];
    const statMap = new Map(statRows.map((s) => [s.ceremony_year, s]));

    const topKeys = getAwardBodyMeta(body).topCategoryKeys;
    const topPh = topKeys.map(() => '?').join(',');
    const userId = getCurrentUserId(c);
    const bpRows = topKeys.length > 0
      ? (db
          .prepare(
            `${awardJoinSql(userId)}
             WHERE ma.award_body = ? AND ma.category_key IN (${topPh}) AND ma.is_winner = 1`
          )
          .all(body, ...topKeys) as unknown as JoinedAwardRow[])
      : [];
    const bpMap = new Map<number, JoinedAwardRow>();
    const topRank = new Map(topKeys.map((k, idx) => [k, idx]));
    for (const r of bpRows) {
      const prev = bpMap.get(r.ceremony_year);
      if (!prev || (topRank.get(r.category_key) ?? 99) < (topRank.get(prev.category_key) ?? 99)) {
        bpMap.set(r.ceremony_year, r);
      }
    }

    // Fallback to top-winning row for ceremonies missing a registered topCategoryKey winner
    const missingYears = ceremonies
      .map((cer) => cer.ceremony_year)
      .filter((y) => !bpMap.has(y));
    if (missingYears.length > 0) {
      const missPh = missingYears.map(() => '?').join(',');
      const fallbackRows = db
        .prepare(
          `${awardJoinSql(userId)}
           WHERE ma.award_body = ? AND ma.is_winner = 1 AND ma.ceremony_year IN (${missPh})
           ORDER BY ma.ceremony_year DESC, ma.id ASC`
        )
        .all(body, ...missingYears) as unknown as JoinedAwardRow[];
      for (const r of fallbackRows) {
        if (!bpMap.has(r.ceremony_year)) bpMap.set(r.ceremony_year, r);
      }
    }

    // Golden Globes dual headline preview: also load best_tv_drama winner per year
    const bsMap = new Map<number, JoinedAwardRow>();
    if (body === 'golden_globes') {
      const bsRows = db
        .prepare(
          `${awardJoinSql(userId)}
           WHERE ma.award_body = 'golden_globes' AND ma.category_key = 'best_tv_drama' AND ma.is_winner = 1`
        )
        .all() as unknown as JoinedAwardRow[];
      for (const r of bsRows) {
        if (!bsMap.has(r.ceremony_year)) bsMap.set(r.ceremony_year, r);
      }
    }

    const dirMap = loadDirectorMap(
      db,
      [...bpMap.values(), ...bsMap.values()].map((r) => r.media_id).filter((id): id is number => id !== null)
    );

    const items: AwardCeremonySummary[] = ceremonies.map((cer) => {
      const st = statMap.get(cer.ceremony_year);
      const bp = bpMap.get(cer.ceremony_year);
      const bs = bsMap.get(cer.ceremony_year);
      return {
        awardBody: cer.award_body,
        ceremonyNumber: cer.ceremony_number,
        ceremonyYear: cer.ceremony_year,
        ceremonyDate: cer.ceremony_date,
        status: cer.status,
        editorialTagline: cer.editorial_tagline,
        highlights: parseHighlights(cer.highlights_json),
        bestPicture: bp
          ? {
              tmdbId: bp.tmdb_id,
              mediaId: bp.media_id,
              titleZh: bp.m_title_zh || bp.film_title_zh,
              titleEn: bp.m_title_original || bp.film_title_en,
              posterUrl: mediaUrlFromPath(bp.poster_path),
              backdropUrl: mediaUrlFromPath(bp.backdrop_path),
              blurhash: bp.blurhash,
              dominantColor: bp.dominant_color,
              directorName: bp.media_id ? dirMap.get(bp.media_id) ?? null : null,
              network: bp.network ?? null,
              ratings: buildRatings(bp),
            }
          : null,
        ...(body === 'golden_globes'
          ? {
              bestSeries: bs
                ? {
                    tmdbId: bs.tmdb_id,
                    mediaId: bs.media_id,
                    titleZh: bs.m_title_zh || bs.film_title_zh,
                    titleEn: bs.m_title_original || bs.film_title_en,
                    posterUrl: mediaUrlFromPath(bs.poster_path),
                    backdropUrl: mediaUrlFromPath(bs.backdrop_path),
                    blurhash: bs.blurhash,
                    dominantColor: bs.dominant_color,
                    directorName: bs.media_id ? dirMap.get(bs.media_id) ?? null : null,
                    network: bs.network ?? null,
                    ratings: buildRatings(bs),
                  }
                : null,
            }
          : {}),
        wonFilmsCount: Number(st?.won_films ?? 0),
        totalNominations: Number(st?.total_noms ?? 0),
        inLibraryCount: Number(st?.in_lib ?? 0),
      };
    });

    return c.json({ awardBody: body, ceremonies: items });
  });

  // 2. GET /api/awards/ceremonies/:year?body=oscars
  app.get('/awards/ceremonies/:year', (c) => {
    const body = parseAwardBody(c.req.query('body'));
    const year = Number(c.req.param('year'));
    if (!Number.isFinite(year)) return c.json({ error: 'Invalid ceremony year' }, 400);

    const cer = db
      .prepare(
        `SELECT award_body, ceremony_number, ceremony_year, ceremony_date, status, editorial_tagline, highlights_json
         FROM award_ceremonies
         WHERE award_body = ? AND ceremony_year = ?`
      )
      .get(body, year) as
      | {
          award_body: AwardBody;
          ceremony_number: number;
          ceremony_year: number;
          ceremony_date: string | null;
          status: 'upcoming' | 'partial' | 'finalized';
          editorial_tagline: string | null;
          highlights_json: string | null;
        }
      | undefined;
    if (!cer) return c.json({ error: 'Ceremony not found' }, 404);

    const userId = getCurrentUserId(c);
    const rows = db
      .prepare(
        `${awardJoinSql(userId)}
         WHERE ma.award_body = ? AND ma.ceremony_year = ?
         ORDER BY ma.is_winner DESC, ma.id ASC`
      )
      .all(body, year) as unknown as JoinedAwardRow[];

    const highlights = parseHighlights(cer.highlights_json);
    const allFilms = aggregateFilmsForCeremony(db, body, year, rows, highlights);
    const winningFilms = allFilms.filter((f) => f.winsCount > 0);
    const bpNomTmdbKeys = new Set(
      rows.filter((r) => isTopAwardCategory(body, r.category_key)).map((r) => filmGroupKey(r))
    );
    const bestPictureNominees = allFilms.filter((f) =>
      bpNomTmdbKeys.has(
        f.tmdbId
          ? `t:${f.mediaType}:${f.tmdbId}`
          : f.imdbId
            ? `i:${f.imdbId.toLowerCase()}`
            : `n:${normalizeAwardText(f.titleOriginal)}`
      )
    );

    const actingDirectingWinners: AwardHonorCard[] = [];
    const seenPortraitKey = new Set<string>();
    const actingWinRows = rows
      .filter((r) => r.is_winner === 1 && r.category_group === 'acting_directing')
      .sort((a, b) => getCategoryOrder(body, a.category_key) - getCategoryOrder(body, b.category_key));
    for (const r of actingWinRows) {
      // For Golden Globes, preserve ALL distinct winning people in split/tie categories (e.g. 2023 80th TV Supporting & 1999 ties)
      const dedupePortraitKey =
        body === 'golden_globes'
          ? `${r.category_key}|${r.person_tmdb_id ?? normalizeAwardText(r.recipient_name)}|${filmGroupKey(r)}`
          : r.category_key;
      if (!seenPortraitKey.has(dedupePortraitKey)) {
        seenPortraitKey.add(dedupePortraitKey);
        actingDirectingWinners.push(toHonorCard(r));
      }
    }

    const featureWinners: AwardHonorCard[] = [];
    const craftWinners: AwardHonorCard[] = [];
    const seenCardCat = new Set<string>();
    const sortedWinRows = rows
      .filter((r) => r.is_winner === 1)
      .sort((a, b) => getCategoryOrder(body, a.category_key) - getCategoryOrder(body, b.category_key));

    for (const r of sortedWinRows) {
      const cardDedupeKey = `${r.category_key}|${filmGroupKey(r)}`;
      if (seenCardCat.has(cardDedupeKey)) continue;
      if (r.category_group === 'feature') {
        seenCardCat.add(cardDedupeKey);
        featureWinners.push(toHonorCard(r));
      } else if (r.category_group === 'craft') {
        seenCardCat.add(cardDedupeKey);
        craftWinners.push(toHonorCard(r));
      }
    }

    const bpWinner = winningFilms.find((f) => f.isBestPictureWinner) ?? winningFilms[0] ?? null;

    // Emmys-specific: 3-track headline winners & standardized network breakdown
    let trackWinners: Partial<Record<EmmyTrackKey, AwardFilmQueueItem>> | undefined;
    let networkBreakdown: { network: string; wins: number; nominations: number }[] | undefined;
    if (body === 'emmys') {
      const tw: Partial<Record<EmmyTrackKey, AwardFilmQueueItem>> = {};
      const trackCatMap: [EmmyTrackKey, string][] = [
        ['drama', 'best_drama_series'],
        ['comedy', 'best_comedy_series'],
        ['limited', 'best_limited_series'],
      ];
      for (const [tr, catKey] of trackCatMap) {
        const directWinner = rows.find((r) => r.category_key === catKey && r.is_winner === 1);
        if (directWinner) {
          const fk = filmGroupKey(directWinner);
          const hit = allFilms.find((f) => {
            const key = f.tmdbId
              ? `t:${f.mediaType}:${f.tmdbId}`
              : f.imdbId
                ? `i:${f.imdbId.toLowerCase()}`
                : `n:${normalizeAwardText(f.titleOriginal)}`;
            return key === fk;
          });
          if (hit) tw[tr] = hit;
        }
        if (!tw[tr]) {
          const fallback = winningFilms.find((f) => f.track === tr);
          if (fallback) tw[tr] = fallback;
        }
      }
      if (Object.keys(tw).length > 0) trackWinners = tw;

      const netMap = new Map<string, { wins: number; nominations: number }>();
      for (const r of rows) {
        const net = r.network?.trim();
        if (!net) continue;
        const e = netMap.get(net) ?? { wins: 0, nominations: 0 };
        e.nominations += 1;
        if (r.is_winner === 1) e.wins += 1;
        netMap.set(net, e);
      }
      if (netMap.size > 0) {
        networkBreakdown = [...netMap.entries()]
          .map(([network, stats]) => ({ network, wins: stats.wins, nominations: stats.nominations }))
          .sort((a, b) => b.wins - a.wins || b.nominations - a.nominations || a.network.localeCompare(b.network));
      }
    }

    // Golden Globes-specific: 5-track winners, dual movie/TV biggest winners, unified studio/network light-bar & same-year Oscar overlap
    let globeTrackWinners: Partial<Record<GlobeTrackKey, AwardFilmQueueItem>> | undefined;
    let dualBiggestWinners: AwardCeremonyDetail['dualBiggestWinners'] | undefined;
    let oscarOverlap: AwardCeremonyDetail['oscarOverlap'] | undefined;
    if (body === 'golden_globes') {
      const gtw: Partial<Record<GlobeTrackKey, AwardFilmQueueItem>> = {};
      const globeCatMap: [GlobeTrackKey, string][] = [
        ['film_drama', 'best_motion_picture_drama'],
        ['film_comedy', 'best_motion_picture_musical_comedy'],
        ['tv_drama', 'best_tv_drama'],
        ['tv_comedy', 'best_tv_comedy'],
        ['tv_limited', 'best_tv_limited'],
      ];
      for (const [tr, catKey] of globeCatMap) {
        const directWinner = rows.find((r) => r.category_key === catKey && r.is_winner === 1);
        if (directWinner) {
          const fk = filmGroupKey(directWinner);
          const hit = allFilms.find((f) => {
            const key = f.tmdbId
              ? `t:${f.mediaType}:${f.tmdbId}`
              : f.imdbId
                ? `i:${f.imdbId.toLowerCase()}`
                : `n:${normalizeAwardText(f.titleOriginal)}`;
            return key === fk;
          });
          if (hit) gtw[tr] = hit;
        }
        if (!gtw[tr]) {
          const fallback = winningFilms.find((f) => f.track === tr);
          if (fallback) gtw[tr] = fallback;
        }
      }
      if (Object.keys(gtw).length > 0) globeTrackWinners = gtw;

      // Dual movie & TV biggest winners classified by category's canonical medium (so TV films in best_tv_limited count under TV)
      const isMovieCategory = (catKey: string, fallbackMediaType: 'movie' | 'tv') =>
        (GOLDEN_GLOBE_CATEGORY_MAP.get(catKey)?.mediaType ?? fallbackMediaType) === 'movie';
      const pickTopByMedium = (target: 'movie' | 'tv') => {
        const agg = new Map<string, { tmdbId: number | null; titleZh: string | null; titleEn: string | null; wins: number; nominations: number }>();
        for (const r of rows) {
          const med = isMovieCategory(r.category_key, r.media_type) ? 'movie' : 'tv';
          if (med !== target) continue;
          const fk = filmGroupKey(r);
          const e = agg.get(fk) ?? {
            tmdbId: r.tmdb_id,
            titleZh: r.m_title_zh || r.film_title_zh,
            titleEn: r.m_title_original || r.film_title_en,
            wins: 0,
            nominations: 0,
          };
          e.nominations += 1;
          if (r.is_winner === 1) e.wins += 1;
          if (!e.titleZh && (r.m_title_zh || r.film_title_zh)) e.titleZh = r.m_title_zh || r.film_title_zh;
          agg.set(fk, e);
        }
        const sorted = [...agg.values()].sort((a, b) => b.wins - a.wins || b.nominations - a.nominations);
        return sorted[0] && sorted[0].wins > 0 ? sorted[0] : null;
      };
      dualBiggestWinners = {
        movie: pickTopByMedium('movie'),
        tv: pickTopByMedium('tv'),
      };

      // Unified studio/network winning distribution (prefer normalized ma.network; fallback to first local studio)
      const netMap = new Map<string, { wins: number; nominations: number }>();
      for (const r of rows) {
        const rawNet = r.network?.trim() || safeJsonArray(r.studios_json)[0]?.trim() || null;
        if (!rawNet) continue;
        const label = rawNet === 'Max' ? 'HBO Max' : rawNet;
        const e = netMap.get(label) ?? { wins: 0, nominations: 0 };
        e.nominations += 1;
        if (r.is_winner === 1) e.wins += 1;
        netMap.set(label, e);
      }
      if (netMap.size > 0) {
        networkBreakdown = [...netMap.entries()]
          .map(([network, stats]) => ({ network, wins: stats.wins, nominations: stats.nominations }))
          .sort((a, b) => b.wins - a.wins || b.nominations - a.nominations || a.network.localeCompare(b.network));
      }

      // Same-year Oscars Bellwether overlap (exact ceremony_year match, media_type = 'movie')
      const oscarRows = db
        .prepare(
          `SELECT ma.tmdb_id, ma.film_title_zh, ma.film_title_en, ma.category_key, ma.is_winner,
                  m.id AS media_id, m.title_zh AS m_title_zh, m.title_original AS m_title_en
           FROM media_awards ma
           LEFT JOIN media_items m ON m.tmdb_id = ma.tmdb_id AND m.media_type = 'movie'
           WHERE ma.award_body = 'oscars' AND ma.ceremony_year = ? AND ma.media_type = 'movie'`
        )
        .all(year) as {
        tmdb_id: number | null;
        film_title_zh: string | null;
        film_title_en: string | null;
        category_key: string;
        is_winner: number;
        media_id: number | null;
        m_title_zh: string | null;
        m_title_en: string | null;
      }[];
      if (oscarRows.length > 0) {
        const globeMovieWinsByTmdb = new Map<number, number>();
        const globeMovieWinsByTitle = new Map<string, number>();
        for (const r of rows) {
          if (r.is_winner !== 1) continue;
          if (!isMovieCategory(r.category_key, r.media_type)) continue;
          if (r.tmdb_id) globeMovieWinsByTmdb.set(r.tmdb_id, (globeMovieWinsByTmdb.get(r.tmdb_id) ?? 0) + 1);
          const tk = normalizeAwardText(r.m_title_original || r.film_title_en);
          if (tk) globeMovieWinsByTitle.set(tk, (globeMovieWinsByTitle.get(tk) ?? 0) + 1);
        }
        const oscarAgg = new Map<string, {
          tmdbId: number | null;
          mediaId: number | null;
          titleZh: string | null;
          titleEn: string | null;
          oscarWins: number;
          oscarNominations: number;
          globeWins: number;
          isOscarBestPicture: boolean;
        }>();
        for (const orw of oscarRows) {
          const titleKey = normalizeAwardText(orw.m_title_en || orw.film_title_en);
          const globeWins =
            (orw.tmdb_id ? globeMovieWinsByTmdb.get(orw.tmdb_id) : undefined) ??
            (titleKey ? globeMovieWinsByTitle.get(titleKey) : undefined) ??
            0;
          if (globeWins <= 0) continue;
          const k = orw.tmdb_id ? `t:${orw.tmdb_id}` : `n:${titleKey}`;
          const e = oscarAgg.get(k) ?? {
            tmdbId: orw.tmdb_id,
            mediaId: orw.media_id,
            titleZh: orw.m_title_zh || orw.film_title_zh,
            titleEn: orw.m_title_en || orw.film_title_en,
            oscarWins: 0,
            oscarNominations: 0,
            globeWins,
            isOscarBestPicture: false,
          };
          e.oscarNominations += 1;
          if (orw.is_winner === 1) {
            e.oscarWins += 1;
            if (orw.category_key === 'best_picture') e.isOscarBestPicture = true;
          }
          oscarAgg.set(k, e);
        }
        const overlapItems = [...oscarAgg.values()]
          .filter((x) => x.oscarWins > 0)
          .sort((a, b) => Number(b.isOscarBestPicture) - Number(a.isOscarBestPicture) || b.oscarWins - a.oscarWins || b.globeWins - a.globeWins);
        oscarOverlap = {
          totalOverlapCount: overlapItems.length,
          items: overlapItems,
        };
      }
    }

    const summary: AwardCeremonySummary = {
      awardBody: cer.award_body,
      ceremonyNumber: cer.ceremony_number,
      ceremonyYear: cer.ceremony_year,
      ceremonyDate: cer.ceremony_date,
      status: cer.status,
      editorialTagline: cer.editorial_tagline,
      highlights,
      bestPicture: bpWinner
        ? {
            tmdbId: bpWinner.tmdbId,
            mediaId: bpWinner.mediaId,
            titleZh: bpWinner.titleZh,
            titleEn: bpWinner.titleOriginal,
            posterUrl: bpWinner.posterUrl,
            backdropUrl: bpWinner.backdropUrl,
            blurhash: bpWinner.blurhash,
            dominantColor: bpWinner.dominantColor,
            directorName: bpWinner.directorName,
            network: bpWinner.network ?? null,
            ratings: bpWinner.ratings,
          }
        : null,
      wonFilmsCount: winningFilms.length,
      totalNominations: rows.length,
      inLibraryCount: allFilms.filter((f) => f.mediaId !== null).length,
    };

    const payload: AwardCeremonyDetail = {
      ceremony: summary,
      winningFilms,
      actingDirectingWinners,
      featureWinners,
      craftWinners,
      bestPictureNominees,
      ...(trackWinners ? { trackWinners } : {}),
      ...(globeTrackWinners ? { globeTrackWinners } : {}),
      ...(dualBiggestWinners ? { dualBiggestWinners } : {}),
      ...(oscarOverlap ? { oscarOverlap } : {}),
      ...(networkBreakdown ? { networkBreakdown } : {}),
    };
    return c.json(payload);
  });

  function buildAwardFilmDossier(
    body: AwardBody,
    allFilmRows: JoinedAwardRow[],
    reqYear: number | null
  ): AwardFilmDossier {
    const yearsMap = new Map<
      number,
      { ceremonyNumber: number; wins: number; noms: number; seasonNumber: number | null }
    >();
    for (const r of allFilmRows) {
      const e = yearsMap.get(r.ceremony_year) ?? {
        ceremonyNumber: r.ceremony_number,
        wins: 0,
        noms: 0,
        seasonNumber: null,
      };
      e.noms++;
      if (r.is_winner === 1) e.wins++;
      if (e.seasonNumber == null && r.season_number != null) e.seasonNumber = r.season_number;
      yearsMap.set(r.ceremony_year, e);
    }

    const totalWinsAllYears = allFilmRows.filter((r) => r.is_winner === 1).length;
    const cumulativeTotals = {
      winsCount: totalWinsAllYears,
      nominationsCount: allFilmRows.length,
      editionsCount: yearsMap.size,
    };
    const repMediaId = allFilmRows.find((r) => r.media_id !== null)?.media_id ?? null;
    const showSeasons =
      body === 'emmys' && repMediaId != null
        ? loadTvSeasonsMap(db, [repMediaId]).get(repMediaId) ?? []
        : [];
    const seriesArc = [...yearsMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([y, v]) => {
        const sm = body === 'emmys' ? resolveEmmySeasonForYear(showSeasons, y, v.seasonNumber) : null;
        return {
          ceremonyYear: y,
          ceremonyNumber: v.ceremonyNumber,
          seasonNumber: sm?.seasonNumber ?? v.seasonNumber,
          ...(body === 'emmys' ? { seasonAirYear: sm?.airYear ?? null } : {}),
          winsCount: v.wins,
          nominationsCount: v.noms,
        };
      });

    const activeYear =
      reqYear && yearsMap.has(reqYear)
        ? reqYear
        : [...yearsMap.keys()].sort((a, b) => b - a)[0];

    const cer = db
      .prepare(
        `SELECT ceremony_number, ceremony_date, highlights_json FROM award_ceremonies
         WHERE award_body = ? AND ceremony_year = ?`
      )
      .get(body, activeYear) as
      | { ceremony_number: number; ceremony_date: string | null; highlights_json: string | null }
      | undefined;

    const yearRows = allFilmRows.filter((r) => r.ceremony_year === activeYear);
    const highlights = parseHighlights(cer?.highlights_json);
    const [film] = aggregateFilmsForCeremony(db, body, activeYear, yearRows, highlights);

    const nominations: AwardNominationItem[] = [...yearRows]
      .sort((a, b) => {
        if (a.is_winner !== b.is_winner) return b.is_winner - a.is_winner;
        return getCategoryOrder(body, a.category_key) - getCategoryOrder(body, b.category_key);
      })
      .map((r) => ({
        id: r.id,
        categoryKey: r.category_key,
        categoryNameZh: r.category_name_zh,
        categoryNameEn: getCategoryNameEn(body, r.category_key),
        categoryGroup: r.category_group,
        isWinner: r.is_winner === 1,
        recipientName: r.p_name_zh || r.recipient_name || r.p_name_original,
        personTmdbId: r.person_tmdb_id,
        personId: r.person_id,
        personProfileUrl: mediaUrlFromPath(r.p_profile_path),
        characterOrNote: r.character_or_note,
        track: r.track ?? null,
        seasonNumber: r.season_number ?? null,
      }));

    // Build career arcs for key people linked to this title via idx_media_awards_person
    const candidatePeople = new Map<number, { name: string; personId: number | null; profileUrl: string | null; isWinner: boolean; order: number }>();
    for (const r of yearRows) {
      if (!r.person_tmdb_id) continue;
      const ord = getCategoryOrder(body, r.category_key);
      const prev = candidatePeople.get(r.person_tmdb_id);
      if (!prev || (r.is_winner === 1 && !prev.isWinner) || ord < prev.order) {
        candidatePeople.set(r.person_tmdb_id, {
          name: r.p_name_zh || r.recipient_name || r.p_name_original || '',
          personId: r.person_id,
          profileUrl: mediaUrlFromPath(r.p_profile_path),
          isWinner: r.is_winner === 1 || Boolean(prev?.isWinner),
          order: ord,
        });
      }
    }

    const sortedCandidates = [...candidatePeople.entries()]
      .sort((a, b) => {
        if (a[1].isWinner !== b[1].isWinner) return a[1].isWinner ? -1 : 1;
        return a[1].order - b[1].order;
      })
      .slice(0, 6);

    const personArcs: AwardPersonArc[] = [];
    const arcStmt = db.prepare(
      `SELECT ma.ceremony_year, ma.ceremony_number, ma.category_key, ma.category_name_zh,
              ma.is_winner, ma.tmdb_id, ma.film_title_zh, ma.film_title_en,
              m.id AS media_id, m.title_zh AS m_title_zh, m.title_original AS m_title_en
       FROM media_awards ma
       LEFT JOIN media_items m ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
       WHERE ma.person_tmdb_id = ? AND ma.award_body = ?
       ORDER BY ma.ceremony_year ASC, ma.is_winner DESC`
    );

    for (const [personTmdbId, meta] of sortedCandidates) {
      const pRows = arcStmt.all(personTmdbId, body) as {
        ceremony_year: number;
        ceremony_number: number;
        category_key: string;
        category_name_zh: string;
        is_winner: number;
        tmdb_id: number | null;
        film_title_zh: string | null;
        film_title_en: string | null;
        media_id: number | null;
        m_title_zh: string | null;
        m_title_en: string | null;
      }[];
      if (pRows.length < 2) continue;

      const nodes: AwardPersonArcNode[] = pRows.map((pr) => ({
        ceremonyYear: pr.ceremony_year,
        ceremonyNumber: pr.ceremony_number,
        categoryKey: pr.category_key,
        categoryNameZh: pr.category_name_zh,
        categoryNameEn: getCategoryNameEn(body, pr.category_key),
        isWinner: pr.is_winner === 1,
        tmdbId: pr.tmdb_id,
        mediaId: pr.media_id,
        filmTitleZh: pr.m_title_zh || pr.film_title_zh,
        filmTitleEn: pr.m_title_en || pr.film_title_en,
      }));
      const firstYear = nodes[0].ceremonyYear;
      const latestYear = nodes[nodes.length - 1].ceremonyYear;
      personArcs.push({
        personTmdbId,
        personId: meta.personId,
        name: meta.name,
        profileUrl: meta.profileUrl,
        totalWins: nodes.filter((n) => n.isWinner).length,
        totalNominations: nodes.length,
        spanYears: Math.max(0, latestYear - firstYear),
        firstYear,
        latestYear,
        nodes,
      });
    }

    // Videos & stills if in local media_items library
    let videos: MediaVideo[] = [];
    if (film.mediaId) {
      const vRows = db
        .prepare(
          `SELECT id, youtube_key, title, video_type, language, published_at
           FROM media_videos WHERE media_id = ?
           ORDER BY CASE video_type WHEN 'Trailer' THEN 0 WHEN 'Teaser' THEN 1 ELSE 2 END, id ASC
           LIMIT 6`
        )
        .all(film.mediaId) as any[];
      videos = vRows.map((v) => ({
        id: v.id,
        youtubeKey: v.youtube_key,
        title: v.title,
        videoType: v.video_type,
        language: v.language,
        publishedAt: v.published_at,
      }));
    }

    // Cross-award bridge links:
    // Golden Globes movie -> same-year Oscars (ceremony_year = activeYear)
    // Golden Globes TV/limited -> relaxed Emmys window (ceremony_year IN (activeYear - 1, activeYear))
    const crossAwards: NonNullable<AwardFilmDossier['crossAwards']> = [];
    if (body === 'golden_globes') {
      const isTvAward = yearRows.some(
        (r) => (GOLDEN_GLOBE_CATEGORY_MAP.get(r.category_key)?.mediaType ?? r.media_type) === 'tv'
      );
      const targetBody: AwardBody = isTvAward ? 'emmys' : 'oscars';
      const candidateYears = isTvAward ? [activeYear - 1, activeYear] : [activeYear];
      const yrPh = candidateYears.map(() => '?').join(',');
      const matchRows = (
        film.tmdbId
          ? db
              .prepare(
                `SELECT ceremony_year, ceremony_number, is_winner
                 FROM media_awards
                 WHERE award_body = ? AND ceremony_year IN (${yrPh}) AND tmdb_id = ? AND media_type = ?`
              )
              .all(targetBody, ...candidateYears, film.tmdbId, film.mediaType)
          : db
              .prepare(
                `SELECT ceremony_year, ceremony_number, is_winner
                 FROM media_awards
                 WHERE award_body = ? AND ceremony_year IN (${yrPh})
                   AND LOWER(film_title_en) = LOWER(?)`
              )
              .all(targetBody, ...candidateYears, film.titleOriginal)
      ) as { ceremony_year: number; ceremony_number: number; is_winner: number }[];
      if (matchRows.length > 0) {
        const byYear = new Map<number, { ceremonyNumber: number; wins: number; noms: number }>();
        for (const mr of matchRows) {
          const e = byYear.get(mr.ceremony_year) ?? { ceremonyNumber: mr.ceremony_number, wins: 0, noms: 0 };
          e.noms += 1;
          if (mr.is_winner === 1) e.wins += 1;
          byYear.set(mr.ceremony_year, e);
        }
        const best = [...byYear.entries()].sort((a, b) => b[1].wins - a[1].wins || b[0] - a[0])[0];
        if (best) {
          crossAwards.push({
            awardBody: targetBody,
            ceremonyYear: best[0],
            ceremonyNumber: best[1].ceremonyNumber,
            winsCount: best[1].wins,
            nominationsCount: best[1].noms,
          });
        }
      }
    }

    return {
      awardBody: body,
      ceremonyYear: activeYear,
      ceremonyNumber: cer?.ceremony_number ?? getAwardBodyMeta(body).estimateCeremonyNumber(activeYear),
      ceremonyDate: cer?.ceremony_date ?? null,
      film,
      nominations,
      personArcs: personArcs.sort((a, b) => b.totalNominations - a.totalNominations || b.totalWins - a.totalWins),
      stills: {
        backdropUrl: film.backdropUrl,
        blurhash: film.blurhash,
        dominantColor: film.dominantColor,
        videos,
      },
      otherYears: [...yearsMap.entries()]
        .filter(([y]) => y !== activeYear)
        .sort((a, b) => b[0] - a[0])
        .map(([y, v]) => ({
          ceremonyYear: y,
          ceremonyNumber: v.ceremonyNumber,
          winsCount: v.wins,
          nominationsCount: v.noms,
        })),
      cumulativeTotals,
      seriesArc,
      ...(crossAwards.length > 0 ? { crossAwards } : {}),
    };
  }

  function queryRowsByTmdbId(
    body: AwardBody,
    tmdbId: number,
    resolvedMediaType: 'movie' | 'tv' | null,
    userId?: number | null
  ): JoinedAwardRow[] {
    const sql = awardJoinSql(userId);
    return (
      resolvedMediaType !== null
        ? db
            .prepare(
              `${sql}
               WHERE ma.award_body = ? AND ma.tmdb_id = ? AND ma.media_type = ?
               ORDER BY ma.ceremony_year DESC, ma.is_winner DESC, ma.id ASC`
            )
            .all(body, tmdbId, resolvedMediaType)
        : db
            .prepare(
              `${sql}
               WHERE ma.award_body = ? AND ma.tmdb_id = ?
               ORDER BY ma.ceremony_year DESC, ma.is_winner DESC, ma.id ASC`
            )
            .all(body, tmdbId)
    ) as unknown as JoinedAwardRow[];
  }

  function queryRowsByTitle(
    body: AwardBody,
    title: string,
    resolvedMediaType: 'movie' | 'tv' | null,
    userId?: number | null
  ): JoinedAwardRow[] {
    const sql = awardJoinSql(userId);
    const exactRows = (
      resolvedMediaType !== null
        ? db
            .prepare(
              `${sql}
               WHERE ma.award_body = ?
                 AND ma.media_type = ?
                 AND (LOWER(ma.film_title_en) = LOWER(?) OR LOWER(ma.film_title_zh) = LOWER(?))
               ORDER BY ma.ceremony_year DESC, ma.is_winner DESC, ma.id ASC`
            )
            .all(body, resolvedMediaType, title, title)
        : db
            .prepare(
              `${sql}
               WHERE ma.award_body = ?
                 AND (LOWER(ma.film_title_en) = LOWER(?) OR LOWER(ma.film_title_zh) = LOWER(?))
               ORDER BY ma.ceremony_year DESC, ma.is_winner DESC, ma.id ASC`
            )
            .all(body, title, title)
    ) as unknown as JoinedAwardRow[];

    if (exactRows.length > 0) return exactRows;

    const norm = normalizeAwardText(title);
    if (!norm) return [];
    const candidateRows = (
      resolvedMediaType !== null
        ? db
            .prepare(
              `${sql}
               WHERE ma.award_body = ? AND ma.media_type = ?
               ORDER BY ma.ceremony_year DESC, ma.is_winner DESC, ma.id ASC`
            )
            .all(body, resolvedMediaType)
        : db
            .prepare(
              `${sql}
               WHERE ma.award_body = ?
               ORDER BY ma.ceremony_year DESC, ma.is_winner DESC, ma.id ASC`
            )
            .all(body)
    ) as unknown as JoinedAwardRow[];

    return candidateRows.filter(
      (r) =>
        (r.film_title_en != null && normalizeAwardText(r.film_title_en) === norm) ||
        (r.film_title_zh != null && normalizeAwardText(r.film_title_zh) === norm)
    );
  }

  // 3. GET /api/awards/films/:tmdbId?body=oscars&year=2025&mediaType=movie|tv
  app.get('/awards/films/:tmdbId', (c) => {
    const body = parseAwardBody(c.req.query('body'));
    const tmdbId = Number(c.req.param('tmdbId'));
    if (!Number.isFinite(tmdbId)) return c.json({ error: 'Invalid tmdbId' }, 400);
    const reqYear = c.req.query('year') ? Number(c.req.query('year')) : null;
    const rawMediaType = c.req.query('mediaType');
    const resolvedMediaType: 'movie' | 'tv' | null =
      rawMediaType === 'movie' || rawMediaType === 'tv'
        ? rawMediaType
        : getDefaultMediaTypeForAward(body);

    const allFilmRows = queryRowsByTmdbId(body, tmdbId, resolvedMediaType, getCurrentUserId(c));
    if (allFilmRows.length === 0) {
      return c.json({ error: 'Title not found in awards archive' }, 404);
    }
    return c.json(buildAwardFilmDossier(body, allFilmRows, reqYear));
  });

  // 3b. GET /api/awards/dossier?body=emmys&year=2026&tmdbId=...&title=...&mediaType=movie|tv
  app.get('/awards/dossier', (c) => {
    const body = parseAwardBody(c.req.query('body'));
    const userId = getCurrentUserId(c);
    const reqYear = c.req.query('year') ? Number(c.req.query('year')) : null;
    const rawMediaType = c.req.query('mediaType');
    const resolvedMediaType: 'movie' | 'tv' | null =
      rawMediaType === 'movie' || rawMediaType === 'tv'
        ? rawMediaType
        : getDefaultMediaTypeForAward(body);

    const rawTmdbId = c.req.query('tmdbId');
    const tmdbId = rawTmdbId ? Number(rawTmdbId) : NaN;
    if (Number.isFinite(tmdbId) && tmdbId > 0) {
      const rows = queryRowsByTmdbId(body, tmdbId, resolvedMediaType, userId);
      if (rows.length === 0) return c.json({ error: 'Title not found in awards archive' }, 404);
      return c.json(buildAwardFilmDossier(body, rows, reqYear));
    }

    const title = (c.req.query('title') || '').trim();
    if (!title) return c.json({ error: 'Missing tmdbId or title' }, 400);

    const rows = queryRowsByTitle(body, title, resolvedMediaType, userId);
    if (rows.length === 0) return c.json({ error: 'Title not found in awards archive' }, 404);
    return c.json(buildAwardFilmDossier(body, rows, reqYear));
  });

  // 4. GET /api/awards/chronicle?body=oscars&category=all|best_picture|...&decade=2020s&tag=...&collectionYear=YYYY
  const FOLIO_CATEGORY_PRIORITY: Record<AwardBody, readonly string[]> = {
    oscars: ['best_picture'],
    emmys: ['best_drama_series', 'best_comedy_series', 'best_limited_series'],
    golden_globes: [
      'best_motion_picture_drama',
      'best_tv_drama',
      'best_motion_picture_musical_comedy',
    ],
  };

  function toCollectionCover(
    body: AwardBody,
    winRow: JoinedAwardRow,
    repRow: JoinedAwardRow
  ): AwardCollectionCover {
    return {
      tmdbId: repRow.tmdb_id,
      mediaId: repRow.media_id,
      mediaType: repRow.media_type,
      titleZh: repRow.m_title_zh || repRow.film_title_zh,
      titleOriginal:
        repRow.m_title_original || repRow.film_title_en || repRow.film_title_zh || 'Unknown',
      posterUrl: mediaUrlFromPath(repRow.poster_path),
      backdropUrl: mediaUrlFromPath(repRow.backdrop_path),
      blurhash: repRow.blurhash,
      dominantColor: repRow.dominant_color,
      categoryKey: winRow.category_key,
      categoryNameZh: winRow.category_name_zh,
      categoryNameEn: getCategoryNameEn(body, winRow.category_key),
    };
  }

  function pickRepresentativeRows(
    body: AwardBody,
    yearRows: JoinedAwardRow[],
    statsByFilmKey: Map<string, { wins: number; noms: number; isBpWinner: boolean }>
  ): { winRow: JoinedAwardRow; repRow: JoinedAwardRow; filmKey: string }[] {
    const groupByFilmKey = new Map<string, JoinedAwardRow[]>();
    for (const r of yearRows) {
      const fk = filmGroupKey(r);
      const arr = groupByFilmKey.get(fk);
      if (arr) arr.push(r);
      else groupByFilmKey.set(fk, [r]);
    }

    const picked: { winRow: JoinedAwardRow; repRow: JoinedAwardRow; filmKey: string }[] = [];
    const usedFilmKeys = new Set<string>();
    const priorityKeys = FOLIO_CATEGORY_PRIORITY[body];

    // 1. Fixed headline category winners in priority order
    for (const catKey of priorityKeys) {
      const match = yearRows.find(
        (r) =>
          r.category_key === catKey &&
          r.is_winner === 1 &&
          !usedFilmKeys.has(filmGroupKey(r))
      );
      if (!match) continue;
      const fk = filmGroupKey(match);
      usedFilmKeys.add(fk);
      const group = groupByFilmKey.get(fk) ?? [match];
      const rep = group.find((x) => x.media_id !== null) ?? match;
      picked.push({ winRow: match, repRow: rep, filmKey: fk });
    }

    // 2. Fill remaining slots up to 3 from distinct winning works (wins desc -> noms desc -> top winner desc)
    if (picked.length < 3) {
      const winnerCandidates: {
        fk: string;
        winRow: JoinedAwardRow;
        repRow: JoinedAwardRow;
        wins: number;
        noms: number;
        isTop: boolean;
      }[] = [];
      for (const [fk, group] of groupByFilmKey.entries()) {
        if (usedFilmKeys.has(fk)) continue;
        const winRow = group.find((r) => r.is_winner === 1);
        if (!winRow) continue;
        const st = statsByFilmKey.get(fk) ?? {
          wins: group.filter((r) => r.is_winner === 1).length,
          noms: group.length,
          isBpWinner: group.some((r) => isTopAwardCategory(body, r.category_key) && r.is_winner === 1),
        };
        const rep = group.find((x) => x.media_id !== null) ?? winRow;
        winnerCandidates.push({
          fk,
          winRow,
          repRow: rep,
          wins: st.wins,
          noms: st.noms,
          isTop: st.isBpWinner,
        });
      }
      winnerCandidates.sort(
        (a, b) =>
          Number(b.isTop) - Number(a.isTop) ||
          b.wins - a.wins ||
          b.noms - a.noms ||
          (a.repRow.m_title_original || a.repRow.film_title_en || '').localeCompare(
            b.repRow.m_title_original || b.repRow.film_title_en || ''
          )
      );
      for (const cand of winnerCandidates) {
        if (picked.length >= 3) break;
        usedFilmKeys.add(cand.fk);
        picked.push({ winRow: cand.winRow, repRow: cand.repRow, filmKey: cand.fk });
      }
    }

    // 3. Fallback to highest-nominated non-winner if a synthetic/upcoming year has no winners
    if (picked.length === 0 && yearRows.length > 0) {
      const firstRow = yearRows[0];
      const fk = filmGroupKey(firstRow);
      const group = groupByFilmKey.get(fk) ?? [firstRow];
      const rep = group.find((x) => x.media_id !== null) ?? firstRow;
      picked.push({ winRow: firstRow, repRow: rep, filmKey: fk });
    }

    return picked;
  }

  app.get('/awards/chronicle', (c) => {
    const body = parseAwardBody(c.req.query('body'));
    const category = (c.req.query('category') || 'all').trim();
    const decade = (c.req.query('decade') || '').trim() || null;
    const rawTag = (c.req.query('tag') || '').trim();
    const tag: AwardCuratedTagKey | null =
      rawTag === 'sweep' || rawTag === 'biggest_snub' || rawTag === 'indie_miracle' || rawTag === 'non_english'
        ? rawTag
        : null;
    const rawCollectionYear = (c.req.query('collectionYear') || '').trim();
    const userId = getCurrentUserId(c);
    const collectionYear = /^\d{4}$/.test(rawCollectionYear) ? Number(rawCollectionYear) : null;

    // Fast path: single-year full collection detail (scans only one ceremony year)
    if (collectionYear !== null) {
      const cer = db
        .prepare(
          `SELECT ceremony_year, ceremony_number, ceremony_date, highlights_json
           FROM award_ceremonies
           WHERE award_body = ? AND ceremony_year = ?`
        )
        .get(body, collectionYear) as
        | {
            ceremony_year: number;
            ceremony_number: number;
            ceremony_date: string | null;
            highlights_json: string | null;
          }
        | undefined;

      const yearRows = db
        .prepare(
          `${awardJoinSql(userId)}
           WHERE ma.award_body = ? AND ma.ceremony_year = ?
           ORDER BY ma.is_winner DESC, ma.id ASC`
        )
        .all(body, collectionYear) as unknown as JoinedAwardRow[];

      if (!cer && yearRows.length === 0) {
        return c.json({ error: 'Collection year not found' }, 404);
      }

      const cerYearRows = db
        .prepare(`SELECT ceremony_year FROM award_ceremonies WHERE award_body = ? ORDER BY ceremony_year ASC`)
        .all(body) as { ceremony_year: number }[];
      const allYears =
        cerYearRows.length > 0
          ? cerYearRows.map((r) => r.ceremony_year)
          : (
              db
                .prepare(
                  `SELECT DISTINCT ceremony_year FROM media_awards WHERE award_body = ? ORDER BY ceremony_year ASC`
                )
                .all(body) as { ceremony_year: number }[]
            ).map((r) => r.ceremony_year);

      const yearIdx = allYears.indexOf(collectionYear);
      const adjacentYears = {
        prev: yearIdx > 0 ? allYears[yearIdx - 1] : null,
        next: yearIdx >= 0 && yearIdx < allYears.length - 1 ? allYears[yearIdx + 1] : null,
      };

      const highlights = parseHighlights(cer?.highlights_json);
      const ceremonyNumber =
        cer?.ceremony_number ??
        yearRows[0]?.ceremony_number ??
        getAwardBodyMeta(body).estimateCeremonyNumber(collectionYear);

      const allFilms = aggregateFilmsForCeremony(db, body, collectionYear, yearRows, highlights);

      // Collect per-film multi-track, multi-medium, and English won-category details
      const extraByFilmKey = new Map<
        string,
        { tracks: Set<string>; mediaTypes: Set<'movie' | 'tv'>; wonCategoriesEn: string[] }
      >();
      const yearStatsMap = new Map<string, { wins: number; noms: number; isBpWinner: boolean }>();
      const groupedRows = new Map<string, JoinedAwardRow[]>();
      for (const r of yearRows) {
        const fk = filmGroupKey(r);
        const arr = groupedRows.get(fk);
        if (arr) arr.push(r);
        else groupedRows.set(fk, [r]);
        const extra = extraByFilmKey.get(fk) ?? {
          tracks: new Set<string>(),
          mediaTypes: new Set<'movie' | 'tv'>(),
          wonCategoriesEn: [],
        };
        if (r.track) extra.tracks.add(r.track);
        const canonicalMedium =
          body === 'golden_globes'
            ? (GOLDEN_GLOBE_CATEGORY_MAP.get(r.category_key)?.mediaType ?? r.media_type)
            : r.media_type;
        extra.mediaTypes.add(canonicalMedium);
        if (r.is_winner === 1) {
          extra.wonCategoriesEn.push(getCategoryNameEn(body, r.category_key));
        }
        extraByFilmKey.set(fk, extra);
      }
      for (const [fk, list] of groupedRows.entries()) {
        yearStatsMap.set(fk, {
          wins: list.filter((r) => r.is_winner === 1).length,
          noms: list.length,
          isBpWinner: list.some((r) => isTopAwardCategory(body, r.category_key) && r.is_winner === 1),
        });
      }

      const collectionItems: AwardCollectionItem[] = allFilms.map((f) => {
        const fk = f.tmdbId
          ? `t:${f.mediaType}:${f.tmdbId}`
          : f.imdbId
            ? `i:${f.imdbId.toLowerCase()}`
            : `n:${normalizeAwardText(f.titleOriginal)}`;
        const extra = extraByFilmKey.get(fk);
        const tracksSet = new Set<string>(extra?.tracks ?? []);
        if (f.track) tracksSet.add(f.track);
        const mediaTypes = extra && extra.mediaTypes.size > 0 ? [...extra.mediaTypes] : [f.mediaType];
        return {
          ceremonyYear: collectionYear,
          ceremonyNumber,
          mediaType: mediaTypes[0] ?? f.mediaType,
          mediaTypes,
          tmdbId: f.tmdbId,
          mediaId: f.mediaId,
          titleZh: f.titleZh,
          titleOriginal: f.titleOriginal,
          posterUrl: f.posterUrl,
          backdropUrl: f.backdropUrl,
          blurhash: f.blurhash,
          dominantColor: f.dominantColor,
          winsCount: f.winsCount,
          nominationsCount: f.nominationsCount,
          isTopWinner: f.isBestPictureWinner,
          track: f.track ?? null,
          tracks: [...tracksSet],
          network: f.network ?? null,
          wonCategoriesZh: f.wonCategories,
          wonCategoriesEn: extra?.wonCategoriesEn ?? [],
          isWatched: f.userState?.status === 'watched',
          userStatus: f.userState?.status ?? null,
          curatedTags: f.curatedTags,
        };
      });

      // Deterministic sort: winners first (top -> wins desc -> noms desc), then nominees (noms desc)
      collectionItems.sort((a, b) => {
        const aWon = a.winsCount > 0 ? 1 : 0;
        const bWon = b.winsCount > 0 ? 1 : 0;
        if (aWon !== bWon) return bWon - aWon;
        if (aWon === 1 && a.isTopWinner !== b.isTopWinner) return a.isTopWinner ? -1 : 1;
        if (a.winsCount !== b.winsCount) return b.winsCount - a.winsCount;
        if (a.nominationsCount !== b.nominationsCount) return b.nominationsCount - a.nominationsCount;
        return a.titleOriginal.localeCompare(b.titleOriginal);
      });

      const reps = pickRepresentativeRows(body, yearRows, yearStatsMap);
      const heroRep =
        reps.find((x) => Boolean(x.repRow.backdrop_path))?.repRow ??
        reps[0]?.repRow ??
        null;

      const winningCount = collectionItems.filter((i) => i.winsCount > 0).length;
      const totalWorksCount = collectionItems.length;
      const watchedCount = collectionItems.filter((i) => i.isWatched).length;

      const collectionDetail: AwardCollectionDetail = {
        awardBody: body,
        ceremonyYear: collectionYear,
        ceremonyNumber,
        ceremonyDate: cer?.ceremony_date ?? null,
        heroBackdropUrl: heroRep ? mediaUrlFromPath(heroRep.backdrop_path) : null,
        heroBlurhash: heroRep?.blurhash ?? null,
        heroDominantColor: heroRep?.dominant_color ?? null,
        heroTitleZh: heroRep ? heroRep.m_title_zh || heroRep.film_title_zh : null,
        heroTitleOriginal: heroRep ? heroRep.m_title_original || heroRep.film_title_en : null,
        adjacentYears,
        winningCount,
        nomineeOnlyCount: totalWorksCount - winningCount,
        totalWorksCount,
        watchedCount,
        items: collectionItems,
      };

      const payload: AwardChronicleResponse = {
        awardBody: body,
        category: 'all',
        decade: null,
        tag: null,
        mode: 'collection_detail',
        collectionDetail,
        items: [],
        watchedCount,
        totalCount: totalWorksCount,
      };
      return c.json(payload);
    }

    // Fetch highlights for biggest_snub classification and compute available decades dynamically
    const cerRows = db
      .prepare(`SELECT ceremony_year, ceremony_number, highlights_json FROM award_ceremonies WHERE award_body = ?`)
      .all(body) as { ceremony_year: number; ceremony_number: number; highlights_json: string | null }[];
    const highlightsMap = new Map(cerRows.map((r) => [r.ceremony_year, parseHighlights(r.highlights_json)]));
    const ceremonyNumberMap = new Map(cerRows.map((r) => [r.ceremony_year, r.ceremony_number]));
    const availableDecades = [
      ...new Set(cerRows.map((r) => `${Math.floor(r.ceremony_year / 10) * 10}s`)),
    ].sort((a, b) => Number(b.slice(0, 4)) - Number(a.slice(0, 4)));

    let minYear = 1800;
    let maxYear = 2999;
    const decadeMatch = decade ? decade.match(/^(\d{3})0s$/) : null;
    if (decadeMatch) {
      minYear = Number(`${decadeMatch[1]}0`);
      maxYear = minYear + 9;
    }

    // Fetch ALL awards for selected year range so each film carries accurate winsCount/nominationsCount & curatedTags
    const allRows = db
      .prepare(
        `${awardJoinSql(userId)}
         WHERE ma.award_body = ?
           AND ma.ceremony_year BETWEEN ? AND ?
         ORDER BY ma.ceremony_year DESC, ma.is_winner DESC, ma.id ASC`
      )
      .all(body, minYear, maxYear) as unknown as JoinedAwardRow[];

    const rowsByYear = new Map<number, JoinedAwardRow[]>();
    const rowsByYearFilm = new Map<string, JoinedAwardRow[]>();
    for (const r of allRows) {
      const yArr = rowsByYear.get(r.ceremony_year);
      if (yArr) yArr.push(r);
      else rowsByYear.set(r.ceremony_year, [r]);

      const k = `${r.ceremony_year}|${filmGroupKey(r)}`;
      const arr = rowsByYearFilm.get(k);
      if (arr) arr.push(r);
      else rowsByYearFilm.set(k, [r]);
    }

    interface FilmStatsMeta {
      wins: number;
      noms: number;
      isBpWinner: boolean;
      wonIntl: boolean;
      isWatched: boolean;
      curatedTags: AwardCuratedTagKey[];
    }
    const filmStatsMap = new Map<string, FilmStatsMeta>();
    for (const [k, list] of rowsByYearFilm.entries()) {
      const rep = list.find((r) => r.media_id !== null) ?? list[0];
      const wins = list.filter((r) => r.is_winner === 1).length;
      const hl = highlightsMap.get(rep.ceremony_year) ?? null;
      const isBiggestSnub = Boolean(
        hl?.biggestSnub &&
          ((rep.tmdb_id && hl.biggestSnub.tmdbId === rep.tmdb_id) ||
            (!rep.tmdb_id && normalizeAwardText(hl.biggestSnub.titleEn) === normalizeAwardText(rep.film_title_en)))
      );
      const curatedTags = classifyAwardFilmTags({
        winsCount: wins,
        nominationsCount: list.length,
        isBiggestSnub,
        originalLanguage: rep.original_language,
        studios: safeJsonArray(rep.studios_json),
        isBestPictureWinner: list.some((r) => isTopAwardCategory(body, r.category_key) && r.is_winner === 1),
        wonInternationalFeature: list.some((r) => r.category_key === 'best_international_feature' && r.is_winner === 1),
      });
      filmStatsMap.set(k, {
        wins,
        noms: list.length,
        isBpWinner: list.some((r) => isTopAwardCategory(body, r.category_key) && r.is_winner === 1),
        wonIntl: list.some((r) => r.category_key === 'best_international_feature' && r.is_winner === 1),
        isWatched: rep.user_status === 'watched',
        curatedTags,
      });
    }

    const items: AwardChronicleItem[] = [];

    if (category === 'all' && tag === null) {
      // Archival Folio collections mode (one 3-layer card per ceremony year) + backward-compatible items
      const collections: AwardYearCollectionCard[] = [];
      for (const year of [...rowsByYear.keys()].sort((a, b) => b - a)) {
        const yearRows = rowsByYear.get(year)!;
        const yearFilmKeys = new Set<string>();
        const localStats = new Map<string, { wins: number; noms: number; isBpWinner: boolean }>();
        let yearWinningCount = 0;
        let yearWatchedCount = 0;
        for (const r of yearRows) {
          const fk = filmGroupKey(r);
          if (yearFilmKeys.has(fk)) continue;
          yearFilmKeys.add(fk);
          const meta = filmStatsMap.get(`${year}|${fk}`)!;
          localStats.set(fk, meta);
          if (meta.wins > 0) yearWinningCount += 1;
          if (meta.isWatched) yearWatchedCount += 1;
        }

        const picked = pickRepresentativeRows(body, yearRows, localStats);
        if (picked.length === 0) continue;

        const primaryPicked = picked[0];
        const primaryCover = toCollectionCover(body, primaryPicked.winRow, primaryPicked.repRow);
        const backCovers = picked
          .slice(1, 3)
          .map((p) => toCollectionCover(body, p.winRow, p.repRow));
        const ceremonyNumber =
          ceremonyNumberMap.get(year) ?? primaryPicked.winRow.ceremony_number;
        const primaryMeta = filmStatsMap.get(`${year}|${primaryPicked.filmKey}`)!;

        collections.push({
          ceremonyYear: year,
          ceremonyNumber,
          primary: primaryCover,
          backCovers,
          highlightTitles: [primaryCover, ...backCovers].map((cov) => ({
            titleZh: cov.titleZh,
            titleOriginal: cov.titleOriginal,
            categoryNameZh: cov.categoryNameZh,
            categoryNameEn: cov.categoryNameEn,
          })),
          totalWorksCount: yearFilmKeys.size,
          winningCount: yearWinningCount,
          nomineeOnlyCount: yearFilmKeys.size - yearWinningCount,
          watchedCount: yearWatchedCount,
          isPrimaryWatched: primaryMeta.isWatched,
        });

        items.push({
          ceremonyYear: year,
          ceremonyNumber,
          categoryKey: primaryPicked.winRow.category_key,
          categoryNameZh: primaryPicked.winRow.category_name_zh,
          categoryNameEn: getCategoryNameEn(body, primaryPicked.winRow.category_key),
          mediaType: primaryPicked.repRow.media_type,
          tmdbId: primaryPicked.repRow.tmdb_id,
          mediaId: primaryPicked.repRow.media_id,
          titleZh: primaryCover.titleZh,
          titleOriginal: primaryCover.titleOriginal,
          posterUrl: primaryCover.posterUrl,
          backdropUrl: primaryCover.backdropUrl,
          blurhash: primaryCover.blurhash,
          dominantColor: primaryCover.dominantColor,
          recipientName: primaryPicked.winRow.p_name_zh || primaryPicked.winRow.recipient_name,
          winsCount: primaryMeta.wins,
          nominationsCount: primaryMeta.noms,
          isWatched: primaryMeta.isWatched,
          userStatus: primaryPicked.repRow.user_status,
          curatedTags: primaryMeta.curatedTags,
        });
      }

      const watchedCount = items.filter((i) => i.isWatched).length;
      const payload: AwardChronicleResponse = {
        awardBody: body,
        category,
        decade,
        tag,
        availableDecades,
        mode: 'collections',
        collections,
        items,
        watchedCount,
        totalCount: items.length,
      };
      return c.json(payload);
    } else if (tag !== null) {
      // Filter films matching the curated tag across all archived years (deduplicated per year+film)
      const matched: AwardChronicleItem[] = [];
      for (const [k, list] of rowsByYearFilm.entries()) {
        const meta = filmStatsMap.get(k)!;
        if (!meta.curatedTags.includes(tag)) continue;
        // If a specific category filter is also selected, ensure this film won/was nominated in it
        let rep = list.find((r) => r.media_id !== null) ?? list[0];
        if (category !== 'all') {
          const catMatch = list.find((r) => r.category_key === category);
          if (!catMatch) continue;
          rep = catMatch;
        }
        matched.push({
          ceremonyYear: rep.ceremony_year,
          ceremonyNumber: rep.ceremony_number,
          categoryKey: rep.category_key,
          categoryNameZh: rep.category_name_zh,
          categoryNameEn: getCategoryNameEn(body, rep.category_key),
          mediaType: rep.media_type,
          tmdbId: rep.tmdb_id,
          mediaId: rep.media_id,
          titleZh: rep.m_title_zh || rep.film_title_zh,
          titleOriginal: rep.m_title_original || rep.film_title_en || rep.film_title_zh || 'Unknown',
          posterUrl: mediaUrlFromPath(rep.poster_path),
          backdropUrl: mediaUrlFromPath(rep.backdrop_path),
          blurhash: rep.blurhash,
          dominantColor: rep.dominant_color,
          recipientName: rep.p_name_zh || rep.recipient_name,
          winsCount: meta.wins,
          nominationsCount: meta.noms,
          isWatched: rep.user_status === 'watched',
          userStatus: rep.user_status,
          curatedTags: meta.curatedTags,
        });
      }
      matched.sort((a, b) => {
        if (a.ceremonyYear !== b.ceremonyYear) return b.ceremonyYear - a.ceremonyYear;
        if (tag === 'biggest_snub') return (b.nominationsCount - b.winsCount) - (a.nominationsCount - a.winsCount);
        return b.winsCount - a.winsCount;
      });
      items.push(...matched);
    } else {
      // Specific category winners per year — deduplicated by (year + filmGroupKey) so tie winners are preserved
      const byYear = new Map<number, JoinedAwardRow[]>();
      const seenYearFilm = new Set<string>();
      for (const r of allRows) {
        if (r.category_key !== category || r.is_winner !== 1) continue;
        const fk = `${r.ceremony_year}|${filmGroupKey(r)}`;
        if (seenYearFilm.has(fk)) continue;
        seenYearFilm.add(fk);
        const arr = byYear.get(r.ceremony_year);
        if (arr) arr.push(r);
        else byYear.set(r.ceremony_year, [r]);
      }
      for (const year of [...byYear.keys()].sort((a, b) => b - a)) {
        for (const winRow of byYear.get(year)!) {
          const fk = `${year}|${filmGroupKey(winRow)}`;
          const group = rowsByYearFilm.get(fk) ?? [winRow];
          const rep = group.find((x) => x.media_id !== null) ?? winRow;
          const meta = filmStatsMap.get(fk)!;
          items.push({
            ceremonyYear: year,
            ceremonyNumber: winRow.ceremony_number,
            categoryKey: winRow.category_key,
            categoryNameZh: winRow.category_name_zh,
            categoryNameEn: getCategoryNameEn(body, winRow.category_key),
            mediaType: rep.media_type,
            tmdbId: rep.tmdb_id,
            mediaId: rep.media_id,
            titleZh: rep.m_title_zh || rep.film_title_zh,
            titleOriginal: rep.m_title_original || rep.film_title_en || rep.film_title_zh || 'Unknown',
            posterUrl: mediaUrlFromPath(rep.poster_path),
            backdropUrl: mediaUrlFromPath(rep.backdrop_path),
            blurhash: rep.blurhash,
            dominantColor: rep.dominant_color,
            recipientName: winRow.p_name_zh || winRow.recipient_name,
            winsCount: meta.wins,
            nominationsCount: meta.noms,
            isWatched: meta.isWatched,
            userStatus: rep.user_status,
            curatedTags: meta.curatedTags,
          });
        }
      }
    }

    const watchedCount = items.filter((i) => i.isWatched).length;
    const payload: AwardChronicleResponse = {
      awardBody: body,
      category,
      decade,
      tag,
      availableDecades,
      mode: 'category',
      items,
      watchedCount,
      totalCount: items.length,
    };
    return c.json(payload);
  });

  return app;
}
