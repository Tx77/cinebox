import type { MediaCard, UserStateInfo, UserStatus } from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';

export interface RawMediaRow {
  id: number;
  tmdb_id: number;
  media_type: 'movie' | 'tv';
  imdb_id: string | null;
  douban_id: string | null;
  title_zh: string | null;
  title_original: string;
  original_language: string | null;
  release_year: number | null;
  release_date: string | null;
  runtime_minutes: number | null;
  certification: string | null;
  origin_country: string | null;
  episode_status: string | null;
  tagline_zh: string | null;
  tagline_original: string | null;
  overview_zh: string | null;
  overview_original: string | null;
  overview_zh_refined: string | null;
  vibe_tags_json: string;
  studios_json?: string;
  llm_model: string | null;
  refined_at: string | null;
  rating_tmdb: number | null;
  rating_imdb: number | null;
  imdb_votes?: number | null;
  rating_rt: number | null;
  rating_rt_audience?: number | null;
  rating_mc: number | null;
  rating_letterboxd?: number | null;
  rating_douban: number | null;
  vote_count: number;
  popularity: number;
  backdrop_path: string | null;
  poster_path: string | null;
  blurhash: string | null;
  dominant_color: string | null;
  source_tag: string | null;
  user_status?: UserStatus | null;
  user_personal_rating?: number | null;
  user_note?: string | null;
  user_watched_at?: string | null;
  user_updated_at?: string | null;
}

export function safeUserId(userId: number | null | undefined): number {
  if (typeof userId === 'number' && Number.isSafeInteger(userId) && userId > 0) return userId;
  return -1;
}

export function mediaUrlFromPath(rel: string | null): string | null {
  if (!rel) return null;
  if (rel.startsWith('http://') || rel.startsWith('https://')) return rel;
  const normalized = rel.replace(/^\/+/, '');
  const isRealBackdropOrPoster =
    (normalized.startsWith('backdrop/') && !normalized.startsWith('backdrop/demo_')) ||
    (normalized.startsWith('poster/') && !normalized.startsWith('poster/demo_'));
  return isRealBackdropOrPoster ? `/media/${normalized}?v=hd` : `/media/${normalized}`;
}

export function safeJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function mediaSelectWithUser(userId?: number | null): string {
  const uid = safeUserId(userId);
  if (uid < 0) {
    return `
  SELECT m.*,
         NULL AS user_status,
         NULL AS user_personal_rating,
         NULL AS user_note,
         NULL AS user_watched_at,
         NULL AS user_updated_at
  FROM media_items m
`;
  }
  return `
  SELECT m.*,
         u.status AS user_status,
         u.personal_rating AS user_personal_rating,
         u.note AS user_note,
         u.watched_at AS user_watched_at,
         u.updated_at AS user_updated_at
  FROM media_items m
  LEFT JOIN userdata.user_states u
    ON u.user_id = ${uid} AND u.tmdb_id = m.tmdb_id AND u.media_type = m.media_type
`;
}

export function hydrateMediaCards(db: CineboxDb, rows: RawMediaRow[]): MediaCard[] {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');

  const genreRows = db
    .prepare(`SELECT media_id, genre_key FROM media_genres WHERE media_id IN (${placeholders})`)
    .all(...ids) as { media_id: number; genre_key: string }[];
  const providerRows = db
    .prepare(`SELECT DISTINCT media_id, provider_key FROM media_providers WHERE media_id IN (${placeholders})`)
    .all(...ids) as { media_id: number; provider_key: string }[];
  const videoRows = db
    .prepare(
      `SELECT media_id, youtube_key, video_type FROM media_videos
       WHERE media_id IN (${placeholders})
       ORDER BY CASE video_type WHEN 'Trailer' THEN 0 WHEN 'Teaser' THEN 1 ELSE 2 END, id ASC`
    )
    .all(...ids) as { media_id: number; youtube_key: string; video_type: string | null }[];

  const genresMap = new Map<number, string[]>();
  for (const g of genreRows) {
    const list = genresMap.get(g.media_id) ?? [];
    list.push(g.genre_key);
    genresMap.set(g.media_id, list);
  }

  const providersMap = new Map<number, string[]>();
  for (const p of providerRows) {
    const list = providersMap.get(p.media_id) ?? [];
    list.push(p.provider_key);
    providersMap.set(p.media_id, list);
  }

  const trailerMap = new Map<number, string>();
  for (const v of videoRows) {
    if (!trailerMap.has(v.media_id)) trailerMap.set(v.media_id, v.youtube_key);
  }

  return rows.map((r) => {
    const userState: UserStateInfo | null = r.user_status
      ? {
          status: r.user_status,
          personalRating: r.user_personal_rating ?? null,
          note: r.user_note ?? null,
          watchedAt: r.user_watched_at ?? null,
          updatedAt: r.user_updated_at ?? new Date().toISOString(),
        }
      : null;

    return {
      id: r.id,
      tmdbId: r.tmdb_id,
      mediaType: r.media_type,
      imdbId: r.imdb_id,
      titleZh: r.title_zh,
      titleOriginal: r.title_original,
      releaseYear: r.release_year,
      releaseDate: r.release_date,
      runtimeMinutes: r.runtime_minutes,
      certification: r.certification,
      originCountry: r.origin_country,
      episodeStatus: r.episode_status,
      genres: genresMap.get(r.id) ?? [],
      providers: providersMap.get(r.id) ?? [],
      taglineZh: r.tagline_zh,
      taglineOriginal: r.tagline_original,
      overviewZh: r.overview_zh,
      overviewOriginal: r.overview_original,
      overviewZhRefined: r.overview_zh_refined,
      vibeTags: safeJsonArray(r.vibe_tags_json),
      ratings: {
        tmdb: r.rating_tmdb,
        imdb: r.rating_imdb,
        imdbVotes: r.imdb_votes ?? null,
        rt: r.rating_rt,
        rtAudience: r.rating_rt_audience ?? null,
        mc: r.rating_mc,
        letterboxd: r.rating_letterboxd ?? null,
        douban: r.rating_douban,
      },
      voteCount: r.vote_count,
      popularity: r.popularity,
      backdropUrl: mediaUrlFromPath(r.backdrop_path),
      posterUrl: mediaUrlFromPath(r.poster_path),
      blurhash: r.blurhash,
      dominantColor: r.dominant_color,
      primaryTrailerKey: trailerMap.get(r.id) ?? null,
      sourceTag: r.source_tag,
      userState,
    };
  });
}
