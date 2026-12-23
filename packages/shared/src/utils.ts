import type { CopyFormat, MediaCard } from './types.js';

/**
 * Pick the highest-priority numeric score for badges/sorting display.
 */
export function getPrimaryScore(item: Pick<MediaCard, 'ratings'>): {
  label: string;
  value: string;
  raw: number;
} | null {
  if (item.ratings.imdb != null && item.ratings.imdb > 0) {
    return { label: 'IMDb', value: item.ratings.imdb.toFixed(1), raw: item.ratings.imdb };
  }
  if (item.ratings.tmdb != null && item.ratings.tmdb > 0) {
    return { label: 'TMDB', value: item.ratings.tmdb.toFixed(1), raw: item.ratings.tmdb };
  }
  if (item.ratings.douban != null && item.ratings.douban > 0) {
    return { label: '豆瓣', value: item.ratings.douban.toFixed(1), raw: item.ratings.douban };
  }
  return null;
}

/**
 * Format search copy text for a media item based on user preference.
 */
export function formatCopyText(
  item: Pick<MediaCard, 'titleZh' | 'titleOriginal' | 'releaseYear' | 'imdbId'>,
  format: CopyFormat
): string {
  if (format === 'imdb_id' && item.imdbId) {
    return item.imdbId;
  }
  if (format === 'zh' && item.titleZh) {
    return item.releaseYear ? `${item.titleZh} ${item.releaseYear}` : item.titleZh;
  }
  return item.releaseYear
    ? `${item.titleOriginal} ${item.releaseYear}`
    : item.titleOriginal;
}

/**
 * Render a custom external link template safely using placeholders.
 */
export function renderCustomLink(
  template: string,
  item: Pick<MediaCard, 'titleZh' | 'titleOriginal' | 'releaseYear' | 'imdbId' | 'tmdbId' | 'mediaType'>
): string {
  return template
    .replaceAll('{title_original}', encodeURIComponent(item.titleOriginal))
    .replaceAll('{title_zh}', encodeURIComponent(item.titleZh || item.titleOriginal))
    .replaceAll('{year}', encodeURIComponent(item.releaseYear ? String(item.releaseYear) : ''))
    .replaceAll('{imdb_id}', encodeURIComponent(item.imdbId || ''))
    .replaceAll('{tmdb_id}', encodeURIComponent(String(item.tmdbId)))
    .replaceAll('{media_type}', encodeURIComponent(item.mediaType));
}

export type ParsedExternalQuery =
  | { kind: 'tmdb'; mediaType: 'movie' | 'tv'; tmdbId: number }
  | { kind: 'imdb'; imdbId: string }
  | { kind: 'text'; query: string };

/**
 * Parse a user search input for TMDB URLs or IMDb IDs (`tt1234567`).
 */
export function parseExternalSearchInput(raw: string): ParsedExternalQuery {
  const input = raw.trim();
  const tmdbMatch = input.match(/themoviedb\.org\/(movie|tv)\/(\d+)/i);
  if (tmdbMatch) {
    return {
      kind: 'tmdb',
      mediaType: tmdbMatch[1].toLowerCase() === 'tv' ? 'tv' : 'movie',
      tmdbId: Number(tmdbMatch[2]),
    };
  }
  const imdbMatch = input.match(/\b(tt\d{6,10})\b/i);
  if (imdbMatch) {
    return {
      kind: 'imdb',
      imdbId: imdbMatch[1].toLowerCase(),
    };
  }
  return { kind: 'text', query: input };
}
