import type {
  AwardBody,
  DiscoverActorCard,
  DiscoverAwardSummary,
  DiscoverCollectionCard,
  DiscoverCollectionDetail,
  DiscoverCollectionKind,
  DiscoverDirectorCard,
  DiscoverDuoCard,
  DiscoverEraCard,
  DiscoverMediaPreview,
  DiscoverPayload,
  DiscoverSpotlight,
  DiscoverStudioCard,
  DiscoverStudioSummary,
  MediaCard,
} from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { hydrateMediaCards, mediaSelectWithUser, mediaUrlFromPath, safeJsonArray, safeUserId, type RawMediaRow } from '../db/mapper.js';
import { buildAwardsShowcase } from './awards-showcase.js';
import { sanitizeSeed } from './home-curator.js';
import { fnv1a01, resolveCuratedDay } from './tonight-picker.js';

export interface LiteDiscoverMedia {
  id: number;
  tmdb_id: number;
  media_type: 'movie' | 'tv';
  title_zh: string | null;
  title_original: string;
  release_year: number | null;
  release_date: string | null;
  runtime_minutes: number | null;
  origin_country: string | null;
  source_tag: string | null;
  rating: number;
  vote_count: number;
  popularity: number;
  backdrop_path: string | null;
  poster_path: string | null;
  blurhash: string | null;
  dominant_color: string | null;
  studios: string[];
  genres: string[];
}

export interface StudioMetaDef {
  taglineZh: string;
  taglineEn: string;
  priority: number;
}

export const STUDIO_META = new Map<string, StudioMetaDef>([
  ['HBO', { taglineZh: '精品剧集厂牌', taglineEn: 'Prestige Television', priority: 100 }],
  ['Marvel Studios', { taglineZh: '漫威电影宇宙', taglineEn: 'Cinematic Universe', priority: 98 }],
  ['Studio Ghibli', { taglineZh: '手绘动画工作室', taglineEn: 'Hand-Drawn Animation', priority: 96 }],
  ['A24', { taglineZh: '独立作者电影厂牌', taglineEn: 'Independent Auteur Cinema', priority: 95 }],
  ['Syncopy', { taglineZh: '诺兰制片厂牌', taglineEn: "Christopher Nolan's Banner", priority: 94 }],
  ['Pixar', { taglineZh: '动画电影工作室', taglineEn: 'Animated Storytelling', priority: 92 }],
  ['Apple TV+', { taglineZh: '电影级原创剧集', taglineEn: 'Original Series', priority: 90 }],
  ['Netflix', { taglineZh: '全球流媒体原创', taglineEn: 'Global Streaming Originals', priority: 86 }],
  ['Disney+', { taglineZh: '动画与幻想原创', taglineEn: 'Worlds of Imagination', priority: 84 }],
  ['Warner Bros. Pictures', { taglineZh: '好莱坞经典制片厂', taglineEn: 'Classic Hollywood Studio', priority: 82 }],
  ['Paramount Pictures', { taglineZh: '经典银幕与院线', taglineEn: 'Iconic Cinema', priority: 80 }],
  ['Legendary Pictures', { taglineZh: '大银幕视效与类型片', taglineEn: 'Epic Blockbusters', priority: 78 }],
  ['Prime Video', { taglineZh: '原创剧集与类型片', taglineEn: 'Bold Originals', priority: 76 }],
  ['TOHO', { taglineZh: '日本老牌电影公司', taglineEn: 'Japanese Cinema Icon', priority: 74 }],
  ['Universal Pictures', { taglineZh: '类型片代表制片厂', taglineEn: 'Genre Defining Films', priority: 72 }],
  ['Columbia Pictures', { taglineZh: '跨世代商业与文艺', taglineEn: 'Enduring Stories', priority: 70 }],
  ['Lightstorm Entertainment', { taglineZh: '卡梅隆制片厂牌', taglineEn: "James Cameron's Studio", priority: 68 }],
  ['Warner Bros. Television', { taglineZh: '长寿口碑剧集工场', taglineEn: 'Classic TV Studio', priority: 64 }],
  ['Searchlight Pictures', { taglineZh: '颁奖季作者与口碑片', taglineEn: 'Awards Season Cinema', priority: 62 }],
  ['DreamWorks Animation', { taglineZh: '喜剧与冒险动画', taglineEn: 'Animated Adventures', priority: 60 }],
]);

// Generic corporate co-producers that clutter a studio curation wall
export const IGNORED_STUDIOS = new Set([
  'Kevin Feige Productions',
  'Pascal Pictures',
  '101 Studios',
  'Bosque Ranch Productions',
  'MTV Entertainment Studios',
  'Pony Canyon',
  'Nippon Television Network Corporation',
]);

export function normalizeStudioName(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === 'Apple TV') return 'Apple TV+';
  return trimmed;
}

export const EUROPEAN_COUNTRIES = new Set([
  'FR', 'DE', 'IT', 'ES', 'SE', 'NO', 'DK', 'IE', 'IS', 'NL', 'BE', 'PL', 'CH', 'AT', 'CZ', 'FI', 'GB',
]);

export interface EraDef {
  key: string;
  labelZh: string;
  labelEn: string;
  subtitleZh: string;
  subtitleEn: string;
  min: number;
  max: number;
}

export const ERA_DEFS: EraDef[] = [
  { key: 'pre1990', labelZh: 'Pre-1990', labelEn: 'Pre-1990', subtitleZh: '1990 年以前', subtitleEn: 'Before 1990', min: 1900, max: 1989 },
  { key: '1990s', labelZh: '1990s', labelEn: '1990s', subtitleZh: '胶片与作者年代', subtitleEn: '1990 – 1999', min: 1990, max: 1999 },
  { key: '2000s', labelZh: '2000s', labelEn: '2000s', subtitleZh: '千禧十年代表作', subtitleEn: '2000 – 2009', min: 2000, max: 2009 },
  { key: '2010s', labelZh: '2010s', labelEn: '2010s', subtitleZh: '视效与作者并行', subtitleEn: '2010 – 2019', min: 2010, max: 2019 },
  { key: '2020s', labelZh: '2020s', labelEn: '2020s', subtitleZh: '2020 – 2023', subtitleEn: '2020 – 2023', min: 2020, max: 2023 },
  { key: '2025', labelZh: '2024+', labelEn: '2024+', subtitleZh: '2024 – 至今', subtitleEn: '2024 – Now', min: 2024, max: 2099 },
];

export interface CollectionCandidate {
  slug: string;
  kind: DiscoverCollectionKind;
  kickerZh: string;
  kickerEn: string;
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
  catalogFallbackUrl: string | null;
  items: LiteDiscoverMedia[];
  sortBy?: (a: LiteDiscoverMedia, b: LiteDiscoverMedia) => number;
}

export function loadAllLiteMedia(db: CineboxDb): {
  allItems: LiteDiscoverMedia[];
  mediaById: Map<number, LiteDiscoverMedia>;
} {
  const rawItems = db
    .prepare(
      `SELECT id, tmdb_id, media_type, title_zh, title_original, release_year, release_date,
              runtime_minutes, origin_country, source_tag,
              effective_rating AS rating,
              vote_count, popularity, backdrop_path, poster_path, blurhash, dominant_color, studios_json
       FROM media_items
       ORDER BY effective_rating DESC, popularity DESC`
    )
    .all() as any[];

  const genreRows = db
    .prepare(`SELECT media_id, genre_key FROM media_genres`)
    .all() as { media_id: number; genre_key: string }[];
  const genresMap = new Map<number, string[]>();
  for (const g of genreRows) {
    const arr = genresMap.get(g.media_id);
    if (arr) arr.push(g.genre_key);
    else genresMap.set(g.media_id, [g.genre_key]);
  }

  const mediaById = new Map<number, LiteDiscoverMedia>();
  const allItems: LiteDiscoverMedia[] = rawItems.map((r) => {
    const m: LiteDiscoverMedia = {
      id: r.id,
      tmdb_id: Number(r.tmdb_id),
      media_type: r.media_type,
      title_zh: r.title_zh,
      title_original: r.title_original,
      release_year: r.release_year,
      release_date: r.release_date ?? null,
      runtime_minutes: r.runtime_minutes != null ? Number(r.runtime_minutes) : null,
      origin_country: r.origin_country,
      source_tag: r.source_tag,
      rating: Number(r.rating || 0),
      vote_count: Number(r.vote_count || 0),
      popularity: Number(r.popularity || 0),
      backdrop_path: r.backdrop_path,
      poster_path: r.poster_path,
      blurhash: r.blurhash,
      dominant_color: r.dominant_color,
      studios: safeJsonArray(r.studios_json).map(normalizeStudioName).filter(Boolean),
      genres: genresMap.get(r.id) ?? [],
    };
    mediaById.set(m.id, m);
    return m;
  });

  return { allItems, mediaById };
}

export function loadWatchedIdSet(db: CineboxDb, userId: number | null | undefined): Set<number> {
  const uid = safeUserId(userId);
  if (uid < 0) return new Set();
  const rows = db
    .prepare(
      `SELECT m.id AS media_id
       FROM media_items m
       JOIN userdata.user_states u
         ON u.user_id = ? AND u.tmdb_id = m.tmdb_id AND u.media_type = m.media_type
       WHERE u.status = 'watched'`
    )
    .all(uid) as { media_id: number }[];
  return new Set(rows.map((r) => Number(r.media_id)));
}

export function avgOf(items: LiteDiscoverMedia[]): number | null {
  const valid = items.filter((m) => m.rating > 0);
  if (valid.length === 0) return null;
  const sum = valid.reduce((acc, m) => acc + m.rating, 0);
  return Number((sum / valid.length).toFixed(1));
}

export function countWatched(items: LiteDiscoverMedia[], watchedIds: Set<number> | null): number | undefined {
  if (!watchedIds) return undefined;
  let count = 0;
  for (const m of items) {
    if (watchedIds.has(m.id)) count++;
  }
  return count;
}

export function displayTitle(m: LiteDiscoverMedia): string {
  return m.title_zh || m.title_original;
}

export function toMediaPreview(m: LiteDiscoverMedia): DiscoverMediaPreview {
  return {
    id: m.id,
    mediaType: m.media_type,
    titleZh: m.title_zh,
    titleOriginal: m.title_original,
    releaseYear: m.release_year,
    rating: m.rating > 0 ? Number(m.rating.toFixed(1)) : null,
    backdropUrl: mediaUrlFromPath(m.backdrop_path),
    posterUrl: mediaUrlFromPath(m.poster_path),
    blurhash: m.blurhash,
    dominantColor: m.dominant_color,
  };
}

function bayesianCanonicalScore(m: LiteDiscoverMedia): number {
  const v = Math.max(0, m.vote_count);
  const priorWeight = 450;
  const priorMean = 7.2;
  const weighted = (v / (v + priorWeight)) * m.rating + (priorWeight / (v + priorWeight)) * priorMean;
  const popBonus = Math.log1p(Math.max(0, m.popularity)) * 0.08;
  return weighted + popBonus;
}

export function sortCanonical(items: LiteDiscoverMedia[], totalItems: number): LiteDiscoverMedia[] {
  const minVotes = totalItems < 60 ? 0 : 200;
  return [...items].sort((a, b) => {
    const aOk = a.vote_count >= minVotes ? 1 : 0;
    const bOk = b.vote_count >= minVotes ? 1 : 0;
    if (aOk !== bOk) return bOk - aOk;
    return bayesianCanonicalScore(b) - bayesianCanonicalScore(a);
  });
}

export function pickBackdrop(
  items: LiteDiscoverMedia[],
  used: Set<string>,
  totalItems = 100
): LiteDiscoverMedia | null {
  const ranked = sortCanonical(items.filter((m) => Boolean(m.backdrop_path)), totalItems);
  const fresh = ranked.find((m) => !used.has(m.backdrop_path!));
  const picked = fresh ?? ranked[0] ?? null;
  if (picked?.backdrop_path) used.add(picked.backdrop_path);
  return picked;
}

function pickPosters(items: LiteDiscoverMedia[], limit = 3, totalItems = 100): string[] {
  const ranked = sortCanonical(items, totalItems);
  const out: string[] = [];
  for (const m of ranked) {
    if (out.length >= limit) break;
    const url = mediaUrlFromPath(m.poster_path);
    if (url && !out.includes(url)) out.push(url);
  }
  return out;
}

export function computeVoteP40(items: LiteDiscoverMedia[]): number {
  const votes = items
    .map((m) => m.vote_count)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  if (votes.length === 0) return 600;
  const idx = Math.floor(votes.length * 0.4);
  return votes[Math.min(idx, votes.length - 1)];
}

export function matchesHiddenGem(
  m: LiteDiscoverMedia,
  ctx: { totalItems: number; p40Votes: number }
): boolean {
  if (ctx.totalItems < 60) {
    return m.rating >= 7.2 && m.vote_count >= 1;
  }
  const maxVotes = Math.min(600, ctx.p40Votes);
  return (
    m.rating >= 7.8 &&
    m.vote_count >= 20 &&
    m.vote_count <= maxVotes &&
    (m.source_tag ?? '') !== 'trending'
  );
}

export function matchesAnniversary(
  m: LiteDiscoverMedia,
  monthTwoDigit: string,
  currentYear: number,
  minRating = 7.5
): boolean {
  const cutoffYear = currentYear - 5;
  if (m.release_year === null || m.release_year > cutoffYear) return false;
  if (!m.release_date || m.release_date.slice(5, 7) !== monthTwoDigit) return false;
  return m.rating >= minRating;
}

export function queryAwardsCrossIds(
  db: CineboxDb
): { oscarGlobe: number[]; emmyGlobe: number[]; acclaimedNominees: number[] } {
  const rows = db
    .prepare(
      `SELECT
         m.id,
         m.media_type,
         MAX(CASE WHEN a.award_body = 'oscars' AND a.is_winner = 1 THEN 1 ELSE 0 END) AS osc_win,
         MAX(CASE WHEN a.award_body = 'golden_globes' AND a.is_winner = 1 THEN 1 ELSE 0 END) AS gg_win,
         MAX(CASE WHEN a.award_body = 'emmys' AND a.is_winner = 1 THEN 1 ELSE 0 END) AS em_win,
         SUM(CASE WHEN a.is_winner = 1 THEN 1 ELSE 0 END) AS total_wins,
         COUNT(*) AS total_noms
       FROM media_awards a
       JOIN media_items m
         ON m.tmdb_id = a.tmdb_id AND m.media_type = a.media_type
       WHERE a.tmdb_id IS NOT NULL
       GROUP BY m.id`
    )
    .all() as {
    id: number;
    media_type: 'movie' | 'tv';
    osc_win: number;
    gg_win: number;
    em_win: number;
    total_wins: number;
    total_noms: number;
  }[];

  const oscarGlobe: number[] = [];
  const emmyGlobe: number[] = [];
  const acclaimedNominees: number[] = [];

  for (const r of rows) {
    const id = Number(r.id);
    if (r.media_type === 'movie' && r.osc_win === 1 && r.gg_win === 1) {
      oscarGlobe.push(id);
    }
    if (r.media_type === 'tv' && r.em_win === 1 && r.gg_win === 1) {
      emmyGlobe.push(id);
    }
    if (Number(r.total_noms) >= 3 && Number(r.total_wins) === 0) {
      acclaimedNominees.push(id);
    }
  }

  return { oscarGlobe, emmyGlobe, acclaimedNominees };
}

export interface SliceDef {
  slug: string;
  kickerZh: string;
  kickerEn: string;
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
  catalogFallbackUrl: string;
  match: (m: LiteDiscoverMedia) => boolean;
}

export const SLICE_DEFS: SliceDef[] = [
  {
    slug: 'genre-scifi',
    kickerZh: '类型切片',
    kickerEn: 'Sci-Fi',
    titleZh: '科幻与未来图景',
    titleEn: 'Sci-Fi & Speculative Worlds',
    subtitleZh: '太空、人工智能与近未来叙事',
    subtitleEn: 'Space, AI and near-future fiction',
    catalogFallbackUrl: '/catalog?genre=scifi&sort=rating',
    match: (m) => m.genres.includes('scifi'),
  },
  {
    slug: 'genre-crime',
    kickerZh: '类型切片',
    kickerEn: 'Crime',
    titleZh: '犯罪与悬疑博弈',
    titleEn: 'Crime & Investigative Drama',
    subtitleZh: '案情推演、警匪与心理暗涌',
    subtitleEn: 'Investigations, noir and suspense',
    catalogFallbackUrl: '/catalog?genre=crime&sort=rating',
    match: (m) => m.genres.includes('crime'),
  },
  {
    slug: 'genre-animation',
    kickerZh: '类型切片',
    kickerEn: 'Animation',
    titleZh: '动画电影与成人寓言',
    titleEn: 'Animated Features & Series',
    subtitleZh: '手绘、定格与三维动画高分作',
    subtitleEn: 'Hand-drawn, stop-motion and CG animation',
    catalogFallbackUrl: '/catalog?genre=animation&sort=rating',
    match: (m) => m.genres.includes('animation'),
  },
  {
    slug: 'genre-documentary',
    kickerZh: '类型切片',
    kickerEn: 'Documentary',
    titleZh: '纪实影像与非虚构',
    titleEn: 'Non-Fiction & Documentary',
    subtitleZh: '人物档案、历史事件与自然观察',
    subtitleEn: 'History, profiles and observation',
    catalogFallbackUrl: '/catalog?genre=documentary&sort=rating',
    match: (m) => m.genres.includes('documentary'),
  },
  {
    slug: 'region-chinese',
    kickerZh: '地区精选',
    kickerEn: 'Chinese Cinema',
    titleZh: '华语影坛代表作',
    titleEn: 'Chinese-Language Cinema',
    subtitleZh: '中国大陆、香港与台湾高分作品',
    subtitleEn: 'Mainland China, Hong Kong & Taiwan',
    catalogFallbackUrl: '/catalog?region=chinese&sort=rating',
    match: (m) => m.origin_country === 'CN' || m.origin_country === 'HK' || m.origin_country === 'TW',
  },
  {
    slug: 'region-jp',
    kickerZh: '地区精选',
    kickerEn: 'Japan',
    titleZh: '日本电影与剧集档案',
    titleEn: 'Japanese Cinema & Series',
    subtitleZh: '名家剧情片与高分日剧、动画',
    subtitleEn: 'Auteurs, drama series and anime',
    catalogFallbackUrl: '/catalog?region=jp&sort=rating',
    match: (m) => m.origin_country === 'JP',
  },
  {
    slug: 'region-europe',
    kickerZh: '地区精选',
    kickerEn: 'Europe',
    titleZh: '欧洲作者电影与剧集',
    titleEn: 'European Cinema & Series',
    subtitleZh: '英、法、德、意及北欧片库精选',
    subtitleEn: 'UK, France, Germany, Italy & Nordic picks',
    catalogFallbackUrl: '/catalog?region=eu&sort=rating',
    match: (m) => Boolean(m.origin_country && EUROPEAN_COUNTRIES.has(m.origin_country)),
  },
  {
    slug: 'runtime-short',
    kickerZh: '片长切片',
    kickerEn: 'Under 100m',
    titleZh: '百分钟以内轻快片单',
    titleEn: 'Tight Cuts Under 100 Minutes',
    subtitleZh: '节奏利落、适合晚间一次看完的电影',
    subtitleEn: 'Movies under 100 minutes for one sitting',
    catalogFallbackUrl: '/catalog?type=movie&sort=rating',
    match: (m) => m.media_type === 'movie' && m.runtime_minutes !== null && m.runtime_minutes > 0 && m.runtime_minutes < 100,
  },
  {
    slug: 'runtime-epic',
    kickerZh: '片长切片',
    kickerEn: '150m+ Epics',
    titleZh: '150 分钟以上长篇巨制',
    titleEn: 'Feature Epics Over 150 Minutes',
    subtitleZh: '跨度宏大、叙事绵密的影院级长片',
    subtitleEn: 'Expansive films running 150 minutes or longer',
    catalogFallbackUrl: '/catalog?type=movie&sort=rating',
    match: (m) => m.media_type === 'movie' && m.runtime_minutes !== null && m.runtime_minutes >= 150,
  },
];

export const SLICE_MAP = new Map(SLICE_DEFS.map((s) => [s.slug, s]));

function materializeCollectionCard(
  cand: CollectionCandidate,
  opts: { isFeatured: boolean; usedBackdrops: Set<string>; watchedIds: Set<number> | null; totalItems: number }
): DiscoverCollectionCard {
  const isHiddenGem = cand.kind === 'hidden_gem';
  const ordered = cand.sortBy
    ? [...cand.items].sort(cand.sortBy)
    : isHiddenGem
      ? [...cand.items].sort((a, b) => b.rating - a.rating || b.vote_count - a.vote_count)
      : sortCanonical(cand.items, opts.totalItems);
  const bd = isHiddenGem
    ? pickBackdrop(ordered, opts.usedBackdrops, 0)
    : pickBackdrop(ordered, opts.usedBackdrops, opts.totalItems);
  const card: DiscoverCollectionCard = {
    id: cand.slug,
    slug: cand.slug,
    kind: cand.kind,
    isFeatured: opts.isFeatured,
    kickerZh: cand.kickerZh,
    kickerEn: cand.kickerEn,
    titleZh: cand.titleZh,
    titleEn: cand.titleEn,
    subtitleZh: cand.subtitleZh,
    subtitleEn: cand.subtitleEn,
    count: ordered.length,
    avgRating: avgOf(ordered),
    backdropUrl: mediaUrlFromPath(bd?.backdrop_path ?? null),
    blurhash: bd?.blurhash ?? null,
    dominantColor: bd?.dominant_color ?? null,
    targetUrl: `/discover/collection/${cand.slug}`,
    catalogFallbackUrl: cand.catalogFallbackUrl,
    previewPosters: pickPosters(ordered, 3, isHiddenGem ? 0 : opts.totalItems),
  };
  const watched = countWatched(ordered, opts.watchedIds);
  if (watched !== undefined) card.watchedCount = watched;
  return card;
}

function scoreSeeded<T>(items: T[], keyFn: (item: T) => string, day: string, seed: string, ns: string): T[] {
  return items
    .map((item) => ({ item, score: fnv1a01(`${day}:${seed}:${ns}:${keyFn(item)}`) }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}

/**
 * Deterministic daily curation engine for GET /api/discover.
 * Never calls ORDER BY RANDOM(), never writes to SQLite, never hits external networks.
 */
export function curateDiscoverPayload(
  db: CineboxDb,
  opts: { rawDay?: string; rawSeed?: string; exclude?: string[]; readOnly?: boolean; userId?: number | null } = {}
): DiscoverPayload {
  const curatedDay = resolveCuratedDay(opts.rawDay);
  const { seed, isCustomSeed } = sanitizeSeed(opts.rawSeed, curatedDay);
  const excludeSet = new Set(
    (opts.exclude ?? [])
      .map((id) => id.trim())
      .filter((id) => id.length > 0 && id.length <= 96)
      .slice(0, 12)
  );
  const readOnly = Boolean(opts.readOnly);
  const userId = safeUserId(opts.userId) > 0 ? opts.userId! : null;
  const currentYear = Number(curatedDay.slice(0, 4));
  const currentMonth = curatedDay.slice(5, 7);
  const currentMonthNum = Number(currentMonth);

  const { allItems, mediaById } = loadAllLiteMedia(db);
  const totalItems = allItems.length;
  const minItemsForShelf = totalItems < 60 ? 2 : 3;
  const watchedIds = userId ? loadWatchedIdSet(db, userId) : null;

  // Build candidate pools for Bento collections (same predicates reused by B1 collection detail)
  const evergreenPool: CollectionCandidate[] = [];
  const hofItems =
    totalItems < 60
      ? allItems.filter((m) => m.rating >= 7.5)
      : allItems.filter((m) => m.rating >= 8.0 && m.vote_count >= 100);
  if (hofItems.length >= minItemsForShelf) {
    evergreenPool.push({
      slug: 'hall-of-fame',
      kind: 'evergreen',
      kickerZh: '高分殿堂',
      kickerEn: 'Hall of Fame',
      titleZh: '8.0+ 影史高分殿堂',
      titleEn: 'Rated 8.0+ Essentials',
      subtitleZh: `横跨电影与剧集的口碑基准 · 收录 ${hofItems.length} 部高分作`,
      subtitleEn: `${hofItems.length} acclaimed films and series`,
      catalogFallbackUrl: '/catalog?minRating=8&sort=rating',
      items: hofItems,
    });
  }
  const prestigeTvItems =
    totalItems < 60
      ? allItems.filter((m) => m.media_type === 'tv' && m.rating >= 7.0)
      : allItems.filter((m) => m.media_type === 'tv' && m.rating >= 8.0);
  if (prestigeTvItems.length >= minItemsForShelf) {
    evergreenPool.push({
      slug: 'prestige-tv',
      kind: 'evergreen',
      kickerZh: '口碑剧集',
      kickerEn: 'Prestige TV',
      titleZh: '8.0+ 口碑剧集榜',
      titleEn: 'Acclaimed Series',
      subtitleZh: `高分长短剧与限定剧精选 · 共 ${prestigeTvItems.length} 部`,
      subtitleEn: `${prestigeTvItems.length} top-rated drama and limited series`,
      catalogFallbackUrl: '/catalog?type=tv&minRating=8&sort=rating',
      items: prestigeTvItems,
    });
  }

  // Hidden gems
  const p40Votes = computeVoteP40(allItems);
  const hiddenGemItems = allItems.filter((m) => matchesHiddenGem(m, { totalItems, p40Votes }));
  const hiddenGemCandidate: CollectionCandidate | null =
    hiddenGemItems.length >= minItemsForShelf
      ? {
          slug: 'hidden-gems',
          kind: 'hidden_gem',
          kickerZh: '冷门遗珠',
          kickerEn: 'Hidden Gems',
          titleZh: '高分冷门遗珠',
          titleEn: 'High-Rated Hidden Gems',
          subtitleZh:
            totalItems < 60
              ? `评分 7.2+ 的小体量馆藏 · 共 ${hiddenGemItems.length} 部`
              : `评分 7.8+ 且评价人数偏少 · 共 ${hiddenGemItems.length} 部`,
          subtitleEn: `${hiddenGemItems.length} underseen titles rated high`,
          catalogFallbackUrl: '/catalog?minRating=7.8&sort=rating',
          items: hiddenGemItems,
        }
      : null;

  // Anniversary of current month
  let annivItems = allItems.filter((m) => matchesAnniversary(m, currentMonth, currentYear, 7.5));
  if (annivItems.length < minItemsForShelf) {
    annivItems = allItems.filter((m) => matchesAnniversary(m, currentMonth, currentYear, 6.5));
  }
  const anniversaryCandidate: CollectionCandidate | null =
    annivItems.length >= minItemsForShelf
      ? {
          slug: `anniversary-${currentMonth}`,
          kind: 'anniversary',
          kickerZh: '当月纪念',
          kickerEn: 'This Month',
          titleZh: `${currentMonthNum} 月影史纪念`,
          titleEn: `Released in Month ${currentMonthNum}`,
          subtitleZh: `${currentMonthNum} 月首映、上映满 5 年的高分作品`,
          subtitleEn: `High-rated titles premiered in month ${currentMonthNum}, 5+ years ago`,
          catalogFallbackUrl: '/catalog?section=archaeology&sort=rating',
          items: annivItems,
          sortBy: (a, b) => (a.release_year ?? 9999) - (b.release_year ?? 9999) || b.rating - a.rating,
        }
      : null;

  // Awards crossover (strict tmdb_id + media_type guard)
  const crossIds = queryAwardsCrossIds(db);
  const awardsCrossPool: CollectionCandidate[] = [];
  const oscarGlobeItems = crossIds.oscarGlobe
    .map((id) => mediaById.get(id))
    .filter((m): m is LiteDiscoverMedia => Boolean(m))
    .sort((a, b) => b.rating - a.rating || b.popularity - a.popularity);
  if (oscarGlobeItems.length >= minItemsForShelf) {
    awardsCrossPool.push({
      slug: 'awards-crossover-oscar-globe',
      kind: 'awards_cross',
      kickerZh: '奖项交叉',
      kickerEn: 'Oscar × Globe',
      titleZh: '奥斯卡与金球双料得主',
      titleEn: 'Oscar & Golden Globe Winners',
      subtitleZh: `同时斩获两项电影大奖 · ${oscarGlobeItems.length} 部入库`,
      subtitleEn: `${oscarGlobeItems.length} films honored by both bodies`,
      catalogFallbackUrl: '/discover/awards?body=oscars',
      items: oscarGlobeItems,
    });
  }
  const emmyGlobeItems = crossIds.emmyGlobe
    .map((id) => mediaById.get(id))
    .filter((m): m is LiteDiscoverMedia => Boolean(m))
    .sort((a, b) => b.rating - a.rating || b.popularity - a.popularity);
  if (emmyGlobeItems.length >= minItemsForShelf) {
    awardsCrossPool.push({
      slug: 'awards-crossover-emmy-globe',
      kind: 'awards_cross',
      kickerZh: '奖项交叉',
      kickerEn: 'Emmy × Globe',
      titleZh: '艾美与金球双料剧集',
      titleEn: 'Emmy & Golden Globe Series',
      subtitleZh: `同时获两大电视荣誉肯定 · ${emmyGlobeItems.length} 部入库`,
      subtitleEn: `${emmyGlobeItems.length} series honored by both bodies`,
      catalogFallbackUrl: '/discover/awards?body=emmys',
      items: emmyGlobeItems,
    });
  }
  const nomineeItems = crossIds.acclaimedNominees
    .map((id) => mediaById.get(id))
    .filter((m): m is LiteDiscoverMedia => Boolean(m))
    .sort((a, b) => b.rating - a.rating || b.popularity - a.popularity);
  if (nomineeItems.length >= minItemsForShelf) {
    awardsCrossPool.push({
      slug: 'awards-acclaimed-nominees',
      kind: 'awards_cross',
      kickerZh: '颁奖季遗珠',
      kickerEn: 'Nominee Archive',
      titleZh: '多次提名未获大奖作品',
      titleEn: '3+ Nominations, Uncrowned',
      subtitleZh: `累计获 3 次及以上提名但尚未获奖 · ${nomineeItems.length} 部`,
      subtitleEn: `${nomineeItems.length} titles with 3+ nominations and no wins`,
      catalogFallbackUrl: '/discover/awards?body=oscars',
      items: nomineeItems,
    });
  }

  // AI Vibe tags (covered by idx_vibe_tag_media), with deterministic slice backfill when empty or < 2
  const vibeTagRows = db
    .prepare(
      `SELECT tag, COUNT(*) AS cnt, GROUP_CONCAT(media_id) AS media_ids
       FROM media_vibe_tags
       GROUP BY tag
       HAVING cnt >= 6
       ORDER BY cnt DESC, tag ASC`
    )
    .all() as { tag: string; cnt: number; media_ids: string }[];

  const vibeCandidates: CollectionCandidate[] = vibeTagRows.map((row) => {
    const ids = String(row.media_ids || '')
      .split(',')
      .map((x) => Number(x))
      .filter((n) => Number.isFinite(n));
    const items = ids
      .map((id) => mediaById.get(id))
      .filter((m): m is LiteDiscoverMedia => Boolean(m))
      .sort((a, b) => b.rating - a.rating || b.popularity - a.popularity);
    return {
      slug: `vibe-${row.tag}`,
      kind: 'vibe',
      kickerZh: '氛围标签',
      kickerEn: 'Mood Tag',
      titleZh: row.tag,
      titleEn: row.tag,
      subtitleZh: `馆藏标签聚簇 · 共 ${items.length} 部作品`,
      subtitleEn: `${items.length} works tagged ${row.tag}`,
      catalogFallbackUrl: `/catalog?vibe=${encodeURIComponent(row.tag)}&sort=rating`,
      items,
    };
  });

  const sliceCandidates: CollectionCandidate[] = [];
  for (const def of SLICE_DEFS) {
    const matched = allItems.filter(def.match);
    if (matched.length < minItemsForShelf) continue;
    sliceCandidates.push({
      slug: def.slug,
      kind: 'slice',
      kickerZh: def.kickerZh,
      kickerEn: def.kickerEn,
      titleZh: def.titleZh,
      titleEn: def.titleEn,
      subtitleZh: def.subtitleZh,
      subtitleEn: def.subtitleEn,
      catalogFallbackUrl: def.catalogFallbackUrl,
      items: matched,
    });
  }

  // Pick 2 mood/slice candidates (prefer real AI vibe tags first, backfill from slice pool)
  const pickedVibes = scoreSeeded(vibeCandidates, (c) => c.slug, curatedDay, seed, 'vibe').slice(0, 2);
  const moodSlicePool: CollectionCandidate[] = [...pickedVibes];
  if (moodSlicePool.length < 2) {
    const needed = 2 - moodSlicePool.length;
    const backfill = scoreSeeded(sliceCandidates, (c) => c.slug, curatedDay, seed, 'slice').slice(0, needed);
    moodSlicePool.push(...backfill);
  }

  // Select 1 featured evergreen + 4 dynamic Bento candidates
  const orderedEvergreen = scoreSeeded(evergreenPool, (c) => c.slug, curatedDay, seed, 'evergreen');
  const orderedCross = scoreSeeded(awardsCrossPool, (c) => c.slug, curatedDay, seed, 'cross');

  const bentoSelection: CollectionCandidate[] = [];
  const pickedSlugs = new Set<string>();
  const addBento = (c: CollectionCandidate | null | undefined) => {
    if (!c || pickedSlugs.has(c.slug) || bentoSelection.length >= 5) return;
    pickedSlugs.add(c.slug);
    bentoSelection.push(c);
  };

  // Slot 0: featured evergreen core
  addBento(orderedEvergreen[0]);
  // Slot 1: hidden gems
  addBento(hiddenGemCandidate);
  // Slot 2: anniversary of current month
  addBento(anniversaryCandidate);
  // Slot 3: awards crossover
  addBento(orderedCross[0]);
  // Slot 4: vibe tag or slice fallback
  for (const ms of moodSlicePool) addBento(ms);
  // Backfill if any category above wasn't available (e.g. demo DB without awards table)
  for (const c of [
    ...orderedEvergreen,
    ...orderedCross,
    ...scoreSeeded(sliceCandidates, (x) => x.slug, curatedDay, seed, 'slice-backfill'),
  ]) {
    addBento(c);
  }

  const usedBackdrops = new Set<string>();

  // 1. Studios aggregation (merge Apple TV -> Apple TV+)
  const studioMap = new Map<string, LiteDiscoverMedia[]>();
  for (const m of allItems) {
    const seenForItem = new Set<string>();
    for (const s of m.studios) {
      if (!s || seenForItem.has(s)) continue;
      seenForItem.add(s);
      const arr = studioMap.get(s);
      if (arr) arr.push(m);
      else studioMap.set(s, [m]);
    }
  }
  const totalStudios = studioMap.size;
  const allStudios: DiscoverStudioSummary[] = [...studioMap.entries()]
    .filter(([name, items]) => {
      if (IGNORED_STUDIOS.has(name)) return false;
      if (totalItems < 60) return items.length >= 1;
      return STUDIO_META.has(name) ? items.length >= 2 : items.length >= 3;
    })
    .map(([name, items]) => {
      const meta = STUDIO_META.get(name);
      return {
        name,
        taglineZh: meta?.taglineZh ?? null,
        taglineEn: meta?.taglineEn ?? null,
        count: items.length,
        avgRating: avgOf(items),
      };
    })
    .sort((a, b) => b.count - a.count || (b.avgRating ?? 0) - (a.avgRating ?? 0) || a.name.localeCompare(b.name))
    .slice(0, 300);

  // Pick 8 featured studios for the Studio Screening Stage (weighted by curated priority, count, and daily seed)
  const stagePool = [...studioMap.entries()].filter(([name, items]) => {
    if (IGNORED_STUDIOS.has(name)) return false;
    if (totalItems < 60) return items.length >= 1;
    const curated = STUDIO_META.has(name);
    return curated ? items.length >= 2 : items.length >= 5;
  });

  const pickedStageStudios = stagePool
    .map(([name, items]) => {
      const prio = STUDIO_META.get(name)?.priority ?? 0;
      const countScore = Math.min(18, Math.log1p(items.length) * 4.2);
      const avg = avgOf(items) ?? 0;
      const jitter = fnv1a01(`${curatedDay}:${seed}:studio:${name}`) * (prio > 0 ? 14 : 9);
      return {
        name,
        items,
        score: prio * 0.42 + countScore + avg * 1.1 + jitter,
      };
    })
    .sort((a, b) => b.score - a.score || b.items.length - a.items.length)
    .slice(0, 8);

  // 2. Directors auteur showcase (6 curated rotating masters; covering-index aggregate first)
  const directorRows = db
    .prepare(
      `SELECT p.id, p.name_zh, p.name_original, p.profile_path, p.biography,
              agg.media_ids, agg.works_count
       FROM (
         SELECT person_id, GROUP_CONCAT(media_id) AS media_ids, COUNT(*) AS works_count
         FROM media_credits
         WHERE role_type = 'director'
         GROUP BY person_id
         ORDER BY works_count DESC, person_id ASC
         LIMIT 60
       ) agg
       JOIN people p ON p.id = agg.person_id
       ORDER BY agg.works_count DESC, p.id ASC`
    )
    .all() as {
    id: number;
    name_zh: string | null;
    name_original: string;
    profile_path: string | null;
    biography: string | null;
    media_ids: string;
    works_count: number;
  }[];

  const totalDirectors = Number(
    (
      db
        .prepare(`SELECT COUNT(DISTINCT person_id) AS cnt FROM media_credits WHERE role_type = 'director'`)
        .get() as { cnt: number }
    ).cnt || 0
  );

  const directorWorksById = new Map<number, LiteDiscoverMedia[]>();
  const directorPool: DiscoverDirectorCard[] = directorRows
    .map((d) => {
      const ids = String(d.media_ids || '')
        .split(',')
        .map((x) => Number(x))
        .filter((n) => Number.isFinite(n));
      const works = ids
        .map((id) => mediaById.get(id))
        .filter((m): m is LiteDiscoverMedia => Boolean(m))
        .sort((a, b) => b.rating - a.rating || b.popularity - a.popularity);
      directorWorksById.set(d.id, works);
      const avg = avgOf(works);
      const bd = works.find((w) => Boolean(w.backdrop_path)) ?? null;
      const jitter = fnv1a01(`${curatedDay}:${seed}:director:${d.id}`) * 14;
      const score = Math.min(works.length, 10) * 4.5 + (avg ?? 0) * 1.6 + (d.profile_path ? 4 : 0) + jitter;
      return {
        score,
        card: {
          id: d.id,
          nameZh: d.name_zh,
          nameOriginal: d.name_original,
          profileUrl: mediaUrlFromPath(d.profile_path),
          biography: d.biography ? d.biography.trim() : null,
          worksCount: works.length,
          avgRating: avg,
          backdropUrl: mediaUrlFromPath(bd?.backdrop_path ?? null),
          blurhash: bd?.blurhash ?? null,
          dominantColor: bd?.dominant_color ?? null,
          topTitles: works.slice(0, 3).map(displayTitle),
          topWorks: works.slice(0, 3).map((w) => ({ id: w.id, title: displayTitle(w) })),
          previewPosters: pickPosters(works, 3),
        } satisfies DiscoverDirectorCard,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((x) => x.card);
  const directors = directorPool.slice(0, 6);

  // 3. Build 3 heterogeneous Editorial Spotlights first (reserve unique backdrops first)
  const spotlights: DiscoverSpotlight[] = [];
  const usedSpotlightTitles = new Set<string>();

  const pushSpotlightFromCollection = (col: CollectionCandidate | null | undefined, labelZh?: string, labelEn?: string) => {
    if (!col || spotlights.length >= 3 || usedSpotlightTitles.has(col.slug)) return;
    const isHiddenGem = col.kind === 'hidden_gem';
    const ordered = col.sortBy
      ? [...col.items].sort(col.sortBy)
      : isHiddenGem
        ? [...col.items].sort((a, b) => b.rating - a.rating || b.vote_count - a.vote_count)
        : sortCanonical(col.items, totalItems);
    const bd = pickBackdrop(ordered, usedBackdrops, isHiddenGem ? 0 : totalItems);
    usedSpotlightTitles.add(col.slug);
    spotlights.push({
      id: `col-${col.slug}`,
      slug: col.slug,
      kickerZh: labelZh ?? col.kickerZh,
      kickerEn: labelEn ?? col.kickerEn,
      titleZh: col.titleZh,
      titleEn: col.titleEn,
      subtitle: col.subtitleZh,
      count: ordered.length,
      avgRating: avgOf(ordered),
      backdropUrl: mediaUrlFromPath(bd?.backdrop_path ?? null),
      blurhash: bd?.blurhash ?? null,
      dominantColor: bd?.dominant_color ?? null,
      targetUrl: `/discover/collection/${col.slug}`,
      catalogFallbackUrl: col.catalogFallbackUrl,
      previewPosters: pickPosters(ordered, 3, isHiddenGem ? 0 : totalItems),
    });
  };

  // Slide 01: dynamic curated theme (hard-exclude previous issue spotlights first, prefer topics not in Bento)
  const slide01AllCandidates = [
    ...scoreSeeded(moodSlicePool, (c) => c.slug, curatedDay, seed, 'hero1-mood'),
    ...scoreSeeded(sliceCandidates, (c) => c.slug, curatedDay, seed, 'hero-slice'),
    ...(hiddenGemCandidate ? [hiddenGemCandidate] : []),
    ...(anniversaryCandidate ? [anniversaryCandidate] : []),
    ...orderedCross,
    ...orderedEvergreen,
  ];
  const slide01NotExcluded = slide01AllCandidates.filter((c) => !excludeSet.has(`col-${c.slug}`));
  const slide01Fresh = slide01NotExcluded.filter((c) => !pickedSlugs.has(c.slug));
  const slide01 = slide01Fresh[0] ?? slide01NotExcluded[0] ?? slide01AllCandidates[0];
  pushSpotlightFromCollection(slide01, '今日策展', "TODAY'S EDITION");

  // Slide 02: alternate between featured studio (top 8) and auteur director (top 12) by day+seed, excluding previous issue
  const preferStudioFirst = fnv1a01(`${curatedDay}:${seed}:hero2-kind`) >= 0.5;
  const heroStudioPool = pickedStageStudios.filter((s) => s.items.some((m) => m.backdrop_path));
  const heroStudioRanked = scoreSeeded(heroStudioPool, (s) => s.name, curatedDay, seed, 'hero-studio');
  const heroStudio =
    heroStudioRanked.find((s) => !excludeSet.has(`studio-${s.name}`)) ?? heroStudioRanked[0];

  const heroDirPool = directorPool.filter((d) => d.backdropUrl && d.worksCount >= (totalItems < 60 ? 1 : 2));
  const heroDirRanked = scoreSeeded(heroDirPool, (d) => String(d.id), curatedDay, seed, 'hero-dir');
  const heroDir =
    heroDirRanked.find((d) => !excludeSet.has(`dir-${d.id}`)) ?? heroDirRanked[0];

  const pushHeroStudio = (allowExcluded = false) => {
    if (!heroStudio || spotlights.length >= 3 || usedSpotlightTitles.has(`studio-${heroStudio.name}`)) return;
    if (!allowExcluded && excludeSet.has(`studio-${heroStudio.name}`)) return;
    const meta = STUDIO_META.get(heroStudio.name);
    const bd = pickBackdrop(heroStudio.items, usedBackdrops);
    usedSpotlightTitles.add(`studio-${heroStudio.name}`);
    spotlights.push({
      id: `studio-${heroStudio.name}`,
      kickerZh: '焦点厂牌',
      kickerEn: 'Studio Focus',
      titleZh: heroStudio.name,
      titleEn: meta?.taglineEn ?? 'Featured Studio',
      subtitle: `${meta?.taglineZh ? `${meta.taglineZh} · ` : ''}收录 ${heroStudio.items.length} 部代表作`,
      count: heroStudio.items.length,
      avgRating: avgOf(heroStudio.items),
      backdropUrl: mediaUrlFromPath(bd?.backdrop_path ?? null),
      blurhash: bd?.blurhash ?? null,
      dominantColor: bd?.dominant_color ?? null,
      targetUrl: `/catalog?studio=${encodeURIComponent(heroStudio.name)}&sort=rating`,
      catalogFallbackUrl: `/catalog?studio=${encodeURIComponent(heroStudio.name)}&sort=rating`,
      previewPosters: pickPosters(heroStudio.items, 3),
    });
  };

  const pushHeroDirector = (allowExcluded = false) => {
    if (!heroDir || spotlights.length >= 3 || usedSpotlightTitles.has(`dir-${heroDir.id}`)) return;
    if (!allowExcluded && excludeSet.has(`dir-${heroDir.id}`)) return;
    const dirWorks = directorWorksById.get(heroDir.id) ?? [];
    const freshBd = pickBackdrop(dirWorks, usedBackdrops);
    usedSpotlightTitles.add(`dir-${heroDir.id}`);
    const bioShort = heroDir.biography
      ? heroDir.biography.slice(0, 88) + (heroDir.biography.length > 88 ? '…' : '')
      : `收录代表作：${heroDir.topTitles.map((t) => `《${t}》`).join(' ')}`;
    spotlights.push({
      id: `dir-${heroDir.id}`,
      kickerZh: '导演档案',
      kickerEn: 'Director Focus',
      titleZh: heroDir.nameZh || heroDir.nameOriginal,
      titleEn: heroDir.nameOriginal,
      subtitle: bioShort,
      count: heroDir.worksCount,
      avgRating: heroDir.avgRating,
      backdropUrl: mediaUrlFromPath(freshBd?.backdrop_path ?? null) ?? heroDir.backdropUrl,
      blurhash: freshBd?.blurhash ?? heroDir.blurhash,
      dominantColor: freshBd?.dominant_color ?? heroDir.dominantColor,
      targetUrl: `/people/${heroDir.id}`,
      catalogFallbackUrl: `/people/${heroDir.id}`,
      previewPosters: heroDir.previewPosters,
    });
  };

  // Slide 03: broad seeded mix across awards crossover, anniversary, hidden gems, slices, evergreen, and duos
  const hero3All = scoreSeeded(
    [
      ...orderedCross,
      ...(hiddenGemCandidate ? [hiddenGemCandidate] : []),
      ...(anniversaryCandidate ? [anniversaryCandidate] : []),
      ...orderedEvergreen,
      ...sliceCandidates,
      ...moodSlicePool,
    ],
    (c) => c.slug,
    curatedDay,
    seed,
    'hero3-mix'
  );
  const hero3NotExcluded = hero3All.filter((c) => !excludeSet.has(`col-${c.slug}`));
  const hero3Fresh = hero3NotExcluded.filter((c) => !pickedSlugs.has(c.slug) && !usedSpotlightTitles.has(c.slug));
  const hero3Candidate =
    hero3Fresh[0] ??
    hero3NotExcluded.find((c) => !usedSpotlightTitles.has(c.slug)) ??
    hero3All.find((c) => !usedSpotlightTitles.has(c.slug));

  if (preferStudioFirst) {
    pushHeroStudio();
    if (spotlights.length < 3) pushSpotlightFromCollection(hero3Candidate);
    if (spotlights.length < 3) pushHeroDirector();
  } else {
    pushHeroDirector();
    if (spotlights.length < 3) pushSpotlightFromCollection(hero3Candidate);
    if (spotlights.length < 3) pushHeroStudio();
  }
  // Pass 1: backfill strictly avoiding previously shown spotlights
  for (const col of hero3NotExcluded) {
    if (spotlights.length >= 3) break;
    pushSpotlightFromCollection(col);
  }
  for (const s of heroStudioRanked) {
    if (spotlights.length >= 3) break;
    if (excludeSet.has(`studio-${s.name}`) || usedSpotlightTitles.has(`studio-${s.name}`)) continue;
    const meta = STUDIO_META.get(s.name);
    const bd = pickBackdrop(s.items, usedBackdrops);
    usedSpotlightTitles.add(`studio-${s.name}`);
    spotlights.push({
      id: `studio-${s.name}`,
      kickerZh: '焦点厂牌',
      kickerEn: 'Studio Focus',
      titleZh: s.name,
      titleEn: meta?.taglineEn ?? 'Featured Studio',
      subtitle: `${meta?.taglineZh ? `${meta.taglineZh} · ` : ''}收录 ${s.items.length} 部代表作`,
      count: s.items.length,
      avgRating: avgOf(s.items),
      backdropUrl: mediaUrlFromPath(bd?.backdrop_path ?? null),
      blurhash: bd?.blurhash ?? null,
      dominantColor: bd?.dominant_color ?? null,
      targetUrl: `/catalog?studio=${encodeURIComponent(s.name)}&sort=rating`,
      catalogFallbackUrl: `/catalog?studio=${encodeURIComponent(s.name)}&sort=rating`,
      previewPosters: pickPosters(s.items, 3),
    });
  }
  // Pass 2: final fallback (only reached on tiny demo libraries when non-excluded pool is exhausted)
  if (spotlights.length < 3) pushHeroStudio(true);
  if (spotlights.length < 3) pushHeroDirector(true);
  for (const col of [hiddenGemCandidate, anniversaryCandidate, ...orderedCross, ...orderedEvergreen, ...sliceCandidates]) {
    if (spotlights.length >= 3) break;
    pushSpotlightFromCollection(col);
  }

  // 4. Materialize Bento collections (strictly after Hero so backdrops stay distinct)
  const collections: DiscoverCollectionCard[] = bentoSelection.map((cand, idx) =>
    materializeCollectionCard(cand, {
      isFeatured: idx === 0,
      usedBackdrops,
      watchedIds,
      totalItems,
    })
  );

  // 5. Materialize Studio Stage cards (canonical works first, 4-5 featured 16:9 previews per studio)
  const studios: DiscoverStudioCard[] = pickedStageStudios.map(({ name, items }) => {
    const meta = STUDIO_META.get(name);
    const canonical = sortCanonical(items, totalItems);
    const bd = pickBackdrop(canonical, usedBackdrops, totalItems);
    const withBd = canonical.filter((m) => Boolean(m.backdrop_path));
    const orderedForPreview = withBd.length >= 4 ? withBd : canonical;
    const featuredWorks = orderedForPreview.slice(0, 5).map(toMediaPreview);
    return {
      name,
      taglineZh: meta?.taglineZh ?? null,
      taglineEn: meta?.taglineEn ?? null,
      count: items.length,
      avgRating: avgOf(items),
      backdropUrl: mediaUrlFromPath(bd?.backdrop_path ?? null),
      blurhash: bd?.blurhash ?? null,
      dominantColor: bd?.dominant_color ?? null,
      previewPosters: pickPosters(canonical, 3, totalItems),
      featuredWorks,
    };
  });

  // 6. Era Rail (Pre-1990 -> 2024+, canonical Bayesian ranking so classics lead)
  const eras: DiscoverEraCard[] = ERA_DEFS.map((def) => {
    const matched = allItems.filter(
      (m) => m.release_year !== null && m.release_year >= def.min && m.release_year <= def.max
    );
    if (matched.length === 0) return null;
    const canonical = sortCanonical(matched, totalItems);
    const bd = pickBackdrop(canonical, usedBackdrops, totalItems);
    const topPool = canonical.filter((m) => Boolean(m.backdrop_path)).slice(0, 14);
    const pool = topPool.length >= 4 ? topPool : canonical.slice(0, 14);
    const rotated = pool
      .map((m, idx) => ({
        m,
        // Keep canonical classics firmly near the front while giving daily seed gentle rotation
        score: (pool.length - idx) * 0.24 + bayesianCanonicalScore(m) * 0.55 + fnv1a01(`${curatedDay}:${seed}:era:${def.key}:${m.id}`) * 0.9,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map((x) => toMediaPreview(x.m));

    return {
      key: def.key,
      labelZh: def.labelZh,
      labelEn: def.labelEn,
      subtitleZh: def.subtitleZh,
      subtitleEn: def.subtitleEn,
      count: matched.length,
      backdropUrl: mediaUrlFromPath(bd?.backdrop_path ?? null),
      blurhash: bd?.blurhash ?? null,
      dominantColor: bd?.dominant_color ?? null,
      featuredWorks: rotated,
    } satisfies DiscoverEraCard;
  }).filter((x): x is DiscoverEraCard => x !== null);

  // 7. Golden Duos (director × top-billed cast, >= 2 collaborations, soft dedup; covering-index aggregate first)
  const duoRows = db
    .prepare(
      `SELECT
         agg.director_id,
         dp.name_zh AS dir_name_zh,
         dp.name_original AS dir_name_original,
         dp.profile_path AS dir_profile_path,
         agg.actor_id,
         ap.name_zh AS act_name_zh,
         ap.name_original AS act_name_original,
         ap.profile_path AS act_profile_path,
         agg.works_count,
         agg.media_ids
       FROM (
         SELECT
           d.person_id AS director_id,
           a.person_id AS actor_id,
           COUNT(*) AS works_count,
           GROUP_CONCAT(d.media_id) AS media_ids
         FROM media_credits d
         JOIN media_credits a
           ON a.media_id = d.media_id
          AND a.role_type = 'cast'
          AND a.display_order <= 5
          AND a.person_id != d.person_id
         WHERE d.role_type = 'director'
         GROUP BY d.person_id, a.person_id
         HAVING works_count >= 2
         ORDER BY works_count DESC, d.person_id ASC, a.person_id ASC
         LIMIT 240
       ) agg
       JOIN people dp ON dp.id = agg.director_id
       JOIN people ap ON ap.id = agg.actor_id
       ORDER BY
         CASE WHEN dp.profile_path IS NOT NULL AND ap.profile_path IS NOT NULL THEN 0 ELSE 1 END,
         agg.works_count DESC,
         agg.director_id ASC,
         agg.actor_id ASC`
    )
    .all() as {
    director_id: number;
    dir_name_zh: string | null;
    dir_name_original: string;
    dir_profile_path: string | null;
    actor_id: number;
    act_name_zh: string | null;
    act_name_original: string;
    act_profile_path: string | null;
    works_count: number;
    media_ids: string;
  }[];

  const scoredDuos = duoRows
    .map((row) => {
      const ids = String(row.media_ids || '')
        .split(',')
        .map((x) => Number(x))
        .filter((n) => Number.isFinite(n));
      const works = ids
        .map((id) => mediaById.get(id))
        .filter((m): m is LiteDiscoverMedia => Boolean(m))
        .sort((a, b) => b.rating - a.rating || (b.release_year ?? 0) - (a.release_year ?? 0));
      const avg = avgOf(works);
      const bothAvatars = Boolean(row.dir_profile_path && row.act_profile_path);
      const hasBackdrop = works.some((w) => Boolean(w.backdrop_path));
      const jitter = fnv1a01(`${curatedDay}:${seed}:duo:${row.director_id}-${row.actor_id}`) * 7.5;
      const score =
        Math.min(works.length, 10) * 6.5 +
        (avg ?? 0) * 1.4 +
        (bothAvatars ? 6 : 0) +
        (hasBackdrop ? 4 : 0) +
        jitter;
      return { row, works, avg, score };
    })
    .filter((entry) => entry.works.length >= 2)
    .sort((a, b) => b.score - a.score);

  const selectedDuoEntries: typeof scoredDuos = [];
  const pickedDuoKeys = new Set<string>();
  const dirCounts = new Map<number, number>();
  const actCounts = new Map<number, number>();

  const runDuoPass = (maxPerPerson: number) => {
    for (const entry of scoredDuos) {
      if (selectedDuoEntries.length >= 6) break;
      const key = `${entry.row.director_id}-${entry.row.actor_id}`;
      if (pickedDuoKeys.has(key)) continue;
      const dc = dirCounts.get(entry.row.director_id) ?? 0;
      const ac = actCounts.get(entry.row.actor_id) ?? 0;
      if (dc >= maxPerPerson || ac >= maxPerPerson) continue;
      pickedDuoKeys.add(key);
      dirCounts.set(entry.row.director_id, dc + 1);
      actCounts.set(entry.row.actor_id, ac + 1);
      selectedDuoEntries.push(entry);
    }
  };
  runDuoPass(1);
  if (selectedDuoEntries.length < 6) runDuoPass(2);

  const duos: DiscoverDuoCard[] = selectedDuoEntries.map(({ row, works, avg }) => {
    const bd = pickBackdrop(works, usedBackdrops);
    return {
      id: `duo-${row.director_id}-${row.actor_id}`,
      director: {
        id: row.director_id,
        nameZh: row.dir_name_zh,
        nameOriginal: row.dir_name_original,
        profileUrl: mediaUrlFromPath(row.dir_profile_path),
      },
      actor: {
        id: row.actor_id,
        nameZh: row.act_name_zh,
        nameOriginal: row.act_name_original,
        profileUrl: mediaUrlFromPath(row.act_profile_path),
      },
      worksCount: works.length,
      avgRating: avg,
      backdropUrl: mediaUrlFromPath(bd?.backdrop_path ?? null),
      blurhash: bd?.blurhash ?? null,
      dominantColor: bd?.dominant_color ?? null,
      works: works.slice(0, 6).map(toMediaPreview),
    };
  });

  // 8. Featured cast filmstrip (top-billed cast, covering-index aggregate first)
  const actorRows = db
    .prepare(
      `SELECT p.id, p.name_zh, p.name_original, p.profile_path,
              agg.media_ids, agg.works_count
       FROM (
         SELECT person_id, GROUP_CONCAT(media_id) AS media_ids, COUNT(*) AS works_count
         FROM media_credits
         WHERE role_type = 'cast' AND display_order <= 5
         GROUP BY person_id
         HAVING works_count >= 2
         ORDER BY works_count DESC, person_id ASC
         LIMIT 120
       ) agg
       JOIN people p ON p.id = agg.person_id
       WHERE p.profile_path IS NOT NULL
       ORDER BY agg.works_count DESC, p.id ASC
       LIMIT 48`
    )
    .all() as {
    id: number;
    name_zh: string | null;
    name_original: string;
    profile_path: string | null;
    media_ids: string;
    works_count: number;
  }[];

  const actors: DiscoverActorCard[] = actorRows
    .map((a) => {
      const works = String(a.media_ids || '')
        .split(',')
        .map((x) => mediaById.get(Number(x)))
        .filter((m): m is LiteDiscoverMedia => Boolean(m))
        .sort((x, y) => y.rating - x.rating || y.popularity - x.popularity);
      const jitter = fnv1a01(`${curatedDay}:${seed}:actor:${a.id}`) * 4.5;
      return {
        score: Math.min(works.length, 15) * 0.9 + jitter,
        card: {
          id: a.id,
          nameZh: a.name_zh,
          nameOriginal: a.name_original,
          profileUrl: mediaUrlFromPath(a.profile_path),
          worksCount: works.length,
          topTitles: works.slice(0, 2).map(displayTitle),
        } satisfies DiscoverActorCard,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((x) => x.card);

  const awardsShowcase = buildAwardsShowcase(db, { readOnly, userId });

  return {
    curatedDay,
    seed,
    isCustomSeed,
    spotlights,
    collections,
    studios,
    allStudios,
    directors,
    duos,
    actors,
    eras,
    awardsShowcase,
    stats: {
      totalItems,
      totalStudios,
      totalDirectors,
    },
  };
}

const COLLECTION_ITEMS_CAP = 240;

const TOP_AWARD_CATEGORIES = new Set([
  'best_picture',
  'best_drama_series',
  'best_comedy_series',
  'best_limited_series',
  'best_motion_picture_drama',
  'best_motion_picture_comedy',
  'best_tv_drama',
  'best_tv_comedy',
  'best_tv_limited',
  'best_animated_feature',
  'best_international_feature',
]);

const AWARD_BODY_SHORT_ZH: Record<AwardBody, string> = {
  oscars: '奥斯卡',
  golden_globes: '金球奖',
  emmys: '艾美奖',
};

const AWARD_BODY_SHORT_EN: Record<AwardBody, string> = {
  oscars: 'Oscar',
  golden_globes: 'Globe',
  emmys: 'Emmy',
};

const AWARD_BODY_RANK: Record<AwardBody, number> = {
  oscars: 0,
  golden_globes: 1,
  emmys: 2,
};

const AWARD_CATEGORY_PRIORITY: Record<string, number> = {
  best_picture: 0,
  best_drama_series: 0,
  best_motion_picture_drama: 0,
  best_comedy_series: 1,
  best_limited_series: 1,
  best_motion_picture_comedy: 1,
  best_tv_drama: 1,
  best_tv_comedy: 2,
  best_tv_limited: 2,
  best_director: 3,
  best_actor: 4,
  best_actress: 4,
  best_animated_feature: 5,
  best_international_feature: 5,
};

function formatAwardShortEn(body: AwardBody, categoryKey: string): string {
  const pretty = categoryKey
    .replace(/^best_/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
  return `${AWARD_BODY_SHORT_EN[body]} ${pretty}`;
}

/**
 * Single indexed batch query mapping collection items -> won major awards.
 * Strict (tmdb_id, media_type) match prevents movie/TV TMDB ID collisions.
 */
function loadAwardsSummaryForItems(
  db: CineboxDb,
  items: MediaCard[]
): Record<number, DiscoverAwardSummary[]> | undefined {
  if (items.length === 0) return undefined;
  const mediaByKey = new Map<string, number[]>();
  const tmdbIds = new Set<number>();
  for (const item of items) {
    if (!item.tmdbId || item.tmdbId <= 0) continue;
    tmdbIds.add(item.tmdbId);
    const key = `${item.tmdbId}:${item.mediaType}`;
    const list = mediaByKey.get(key);
    if (list) list.push(item.id);
    else mediaByKey.set(key, [item.id]);
  }
  if (tmdbIds.size === 0) return undefined;

  const idsArr = [...tmdbIds];
  const ph = idsArr.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT award_body, ceremony_year, category_key, category_name_zh, tmdb_id, media_type
       FROM media_awards
       WHERE is_winner = 1 AND tmdb_id IN (${ph})`
    )
    .all(...idsArr) as {
    award_body: AwardBody;
    ceremony_year: number;
    category_key: string;
    category_name_zh: string;
    tmdb_id: number;
    media_type: string;
  }[];

  if (rows.length === 0) return undefined;

  const grouped = new Map<number, DiscoverAwardSummary[]>();
  const seenPerMedia = new Map<number, Set<string>>();

  for (const r of rows) {
    const key = `${r.tmdb_id}:${r.media_type}`;
    const targetIds = mediaByKey.get(key);
    if (!targetIds) continue;
    const prefix = AWARD_BODY_SHORT_ZH[r.award_body] ?? '';
    const catZh = (r.category_name_zh || '').trim();
    const labelZh = catZh.startsWith(prefix) ? catZh : `${prefix}${catZh}`;
    const entry: DiscoverAwardSummary = {
      body: r.award_body,
      year: r.ceremony_year,
      labelZh,
      labelEn: formatAwardShortEn(r.award_body, r.category_key),
      categoryKey: r.category_key,
      isTopWinner: TOP_AWARD_CATEGORIES.has(r.category_key),
    };
    const dedupeToken = `${r.award_body}:${r.category_key}`;
    for (const mid of targetIds) {
      let seen = seenPerMedia.get(mid);
      if (!seen) {
        seen = new Set<string>();
        seenPerMedia.set(mid, seen);
      }
      if (seen.has(dedupeToken)) continue;
      seen.add(dedupeToken);
      const bucket = grouped.get(mid);
      if (bucket) bucket.push(entry);
      else grouped.set(mid, [entry]);
    }
  }

  if (grouped.size === 0) return undefined;

  const out: Record<number, DiscoverAwardSummary[]> = {};
  for (const [mid, list] of grouped.entries()) {
    list.sort((a, b) => {
      const pa = AWARD_CATEGORY_PRIORITY[a.categoryKey] ?? 10;
      const pb = AWARD_CATEGORY_PRIORITY[b.categoryKey] ?? 10;
      if (pa !== pb) return pa - pb;
      const ba = AWARD_BODY_RANK[a.body] ?? 9;
      const bb = AWARD_BODY_RANK[b.body] ?? 9;
      if (ba !== bb) return ba - bb;
      return b.year - a.year;
    });
    out[mid] = list.slice(0, 3);
  }
  return out;
}

function hydrateIdsInOrder(db: CineboxDb, orderedIds: number[], userId: number | null): MediaCard[] {
  const limited = orderedIds.slice(0, COLLECTION_ITEMS_CAP);
  if (limited.length === 0) return [];
  const ph = limited.map(() => '?').join(',');
  const rawRows = db
    .prepare(`${mediaSelectWithUser(userId)} WHERE m.id IN (${ph})`)
    .all(...limited) as unknown as RawMediaRow[];
  const hydrated = hydrateMediaCards(db, rawRows);
  const byId = new Map<number, MediaCard>(hydrated.map((card) => [card.id, card]));
  const out: MediaCard[] = [];
  for (const id of limited) {
    const card = byId.get(id);
    if (!card) continue;
    out.push(card);
  }
  return out;
}

function computeYearRange(items: LiteDiscoverMedia[]): [number, number] | null {
  const years = items
    .map((m) => m.release_year)
    .filter((y): y is number => typeof y === 'number' && y >= 1880 && y <= 2100);
  if (years.length === 0) return null;
  return [Math.min(...years), Math.max(...years)];
}

/**
 * Resolve a single curated collection detail page by slug, sharing exact predicates
 * with curateDiscoverPayload() so stats.totalCount always matches homepage card count.
 */
export function resolveDiscoverCollection(
  db: CineboxDb,
  rawSlug: string,
  opts: { rawDay?: string; readOnly?: boolean; userId?: number | null } = {}
): DiscoverCollectionDetail | null {
  let slug: string;
  try {
    slug = decodeURIComponent(rawSlug).trim();
  } catch {
    return null;
  }
  if (!slug || slug.length > 96) return null;

  const curatedDay = resolveCuratedDay(opts.rawDay);
  const readOnly = Boolean(opts.readOnly);
  const currentYear = Number(curatedDay.slice(0, 4));
  const { allItems, mediaById } = loadAllLiteMedia(db);
  const totalItems = allItems.length;
  if (totalItems === 0) return null;

  const minItemsForShelf = totalItems < 60 ? 2 : 3;

  let kind: DiscoverCollectionDetail['kind'] | null = null;
  let kickerZh = '';
  let kickerEn = '';
  let titleZh = '';
  let titleEn = '';
  let descriptionZh = '';
  let descriptionEn = '';
  let defaultView: 'timeline' | 'wall' = 'wall';
  let catalogFallbackUrl: string | null = null;
  let matched: LiteDiscoverMedia[] = [];
  let duoMeta: DiscoverCollectionDetail['duo'] | undefined;
  let skipCanonicalBackdrop = false;

  if (slug === 'hall-of-fame') {
    matched =
      totalItems < 60
        ? allItems.filter((m) => m.rating >= 7.5)
        : allItems.filter((m) => m.rating >= 8.0 && m.vote_count >= 100);
    kind = 'evergreen';
    kickerZh = '高分殿堂';
    kickerEn = 'Hall of Fame';
    titleZh = '8.0+ 影史高分殿堂';
    titleEn = 'Rated 8.0+ Essentials';
    descriptionZh = `横跨电影与剧集的口碑基准，按年份整理当前馆藏中的 ${matched.length} 部高分作品。`;
    descriptionEn = `A chronological index of ${matched.length} acclaimed films and series in the library.`;
    defaultView = 'timeline';
    catalogFallbackUrl = '/catalog?minRating=8&sort=rating';
  } else if (slug === 'prestige-tv') {
    matched =
      totalItems < 60
        ? allItems.filter((m) => m.media_type === 'tv' && m.rating >= 7.0)
        : allItems.filter((m) => m.media_type === 'tv' && m.rating >= 8.0);
    kind = 'evergreen';
    kickerZh = '口碑剧集';
    kickerEn = 'Prestige TV';
    titleZh = '8.0+ 口碑剧集榜';
    titleEn = 'Acclaimed Series';
    descriptionZh = `收录剧情、喜剧与限定剧高分代表作，共 ${matched.length} 部。`;
    descriptionEn = `${matched.length} top-rated drama, comedy, and limited series.`;
    defaultView = 'wall';
    catalogFallbackUrl = '/catalog?type=tv&minRating=8&sort=rating';
  } else if (slug === 'hidden-gems') {
    const p40Votes = computeVoteP40(allItems);
    matched = allItems.filter((m) => matchesHiddenGem(m, { totalItems, p40Votes }));
    kind = 'hidden_gem';
    kickerZh = '冷门遗珠';
    kickerEn = 'Hidden Gems';
    titleZh = '高分冷门遗珠';
    titleEn = 'High-Rated Hidden Gems';
    descriptionZh =
      totalItems < 60
        ? `评分 7.2+ 的小体量馆藏精选，共 ${matched.length} 部。`
        : `评分 7.8+ 且评价人数处于后 40% 的冷门佳作，共 ${matched.length} 部。`;
    descriptionEn = `${matched.length} underseen titles with strong audience ratings.`;
    defaultView = 'wall';
    catalogFallbackUrl = '/catalog?minRating=7.8&sort=rating';
    skipCanonicalBackdrop = true;
  } else if (/^anniversary-(0[1-9]|1[0-2])$/.test(slug)) {
    const mm = slug.slice('anniversary-'.length);
    const monthNum = Number(mm);
    matched = allItems.filter((m) => matchesAnniversary(m, mm, currentYear, 7.5));
    if (matched.length < minItemsForShelf) {
      matched = allItems.filter((m) => matchesAnniversary(m, mm, currentYear, 6.5));
    }
    if (matched.length === 0) return null;
    kind = 'anniversary';
    kickerZh = '当月纪念';
    kickerEn = 'This Month';
    titleZh = `${monthNum} 月影史纪念`;
    titleEn = `Premiered in Month ${monthNum}`;
    descriptionZh = `历年 ${monthNum} 月首映、上映满 5 年的高分作品，共 ${matched.length} 部。`;
    descriptionEn = `${matched.length} high-rated works first released in month ${monthNum}, 5+ years ago.`;
    defaultView = 'timeline';
    catalogFallbackUrl = '/catalog?section=archaeology&sort=rating';
  } else if (slug.startsWith('vibe-')) {
    const tag = slug.slice('vibe-'.length).trim();
    if (!tag) return null;
    const rows = db
      .prepare(`SELECT media_id FROM media_vibe_tags WHERE tag = ?`)
      .all(tag) as { media_id: number }[];
    if (rows.length === 0) return null;
    matched = rows
      .map((r) => mediaById.get(Number(r.media_id)))
      .filter((m): m is LiteDiscoverMedia => Boolean(m));
    kind = 'vibe';
    kickerZh = '氛围标签';
    kickerEn = 'Mood Tag';
    titleZh = tag;
    titleEn = tag;
    descriptionZh = `馆藏标签「${tag}」关联作品，共 ${matched.length} 部。`;
    descriptionEn = `${matched.length} titles tagged with "${tag}".`;
    defaultView = 'wall';
    catalogFallbackUrl = `/catalog?vibe=${encodeURIComponent(tag)}&sort=rating`;
  } else if (SLICE_MAP.has(slug)) {
    const def = SLICE_MAP.get(slug)!;
    matched = allItems.filter(def.match);
    if (matched.length === 0) return null;
    kind = 'slice';
    kickerZh = def.kickerZh;
    kickerEn = def.kickerEn;
    titleZh = def.titleZh;
    titleEn = def.titleEn;
    descriptionZh = `${def.subtitleZh}，当前馆藏共 ${matched.length} 部。`;
    descriptionEn = `${def.subtitleEn}. ${matched.length} titles currently archived.`;
    defaultView = 'wall';
    catalogFallbackUrl = def.catalogFallbackUrl;
  } else if (slug.startsWith('era-')) {
    const eraKey = slug.slice('era-'.length);
    const eraDef = ERA_DEFS.find((e) => e.key === eraKey);
    if (!eraDef) return null;
    matched = allItems.filter(
      (m) => m.release_year !== null && m.release_year >= eraDef.min && m.release_year <= eraDef.max
    );
    if (matched.length === 0) return null;
    kind = 'era';
    kickerZh = '影史年代';
    kickerEn = 'Cinema Era';
    titleZh = eraDef.key === 'pre1990' ? '1990 年以前' : eraDef.labelZh;
    titleEn = eraDef.labelEn;
    descriptionZh = `${eraDef.subtitleZh} · 当前馆藏收录 ${matched.length} 部作品，按年份纵向陈列。`;
    descriptionEn = `${eraDef.subtitleEn} · ${matched.length} titles arranged chronologically.`;
    defaultView = 'timeline';
    catalogFallbackUrl = `/catalog?yearStop=${encodeURIComponent(eraDef.key)}&sort=rating`;
  } else if (
    slug === 'awards-crossover-oscar-globe' ||
    slug === 'awards-crossover-emmy-globe' ||
    slug === 'awards-acclaimed-nominees'
  ) {
    const cross = queryAwardsCrossIds(db);
    if (slug === 'awards-crossover-oscar-globe') {
      matched = cross.oscarGlobe.map((id) => mediaById.get(id)).filter((m): m is LiteDiscoverMedia => Boolean(m));
      kickerZh = '奖项交叉';
      kickerEn = 'Oscar × Globe';
      titleZh = '奥斯卡与金球双料得主';
      titleEn = 'Oscar & Golden Globe Winners';
      descriptionZh = `同时斩获奥斯卡与金球奖的入库电影，共 ${matched.length} 部。`;
      descriptionEn = `${matched.length} films honored with wins at both the Oscars and Golden Globes.`;
      catalogFallbackUrl = '/discover/awards?body=oscars';
    } else if (slug === 'awards-crossover-emmy-globe') {
      matched = cross.emmyGlobe.map((id) => mediaById.get(id)).filter((m): m is LiteDiscoverMedia => Boolean(m));
      kickerZh = '奖项交叉';
      kickerEn = 'Emmy × Globe';
      titleZh = '艾美与金球双料剧集';
      titleEn = 'Emmy & Golden Globe Series';
      descriptionZh = `同时获艾美奖与金球奖肯定的入库剧集，共 ${matched.length} 部。`;
      descriptionEn = `${matched.length} television series winning at both the Emmys and Golden Globes.`;
      catalogFallbackUrl = '/discover/awards?body=emmys';
    } else {
      matched = cross.acclaimedNominees.map((id) => mediaById.get(id)).filter((m): m is LiteDiscoverMedia => Boolean(m));
      kickerZh = '颁奖季遗珠';
      kickerEn = 'Nominee Archive';
      titleZh = '多次提名未获大奖作品';
      titleEn = '3+ Nominations, Uncrowned';
      descriptionZh = `在三大奖项累计获 3 次及以上提名但尚未获奖的作品，共 ${matched.length} 部。`;
      descriptionEn = `${matched.length} titles with 3+ nominations across the major archives and zero wins.`;
      catalogFallbackUrl = '/discover/awards?body=oscars';
    }
    if (matched.length === 0) return null;
    kind = 'awards_cross';
    defaultView = 'wall';
  } else if (/^duo-(\d+)-(\d+)$/.test(slug)) {
    const m = /^duo-(\d+)-(\d+)$/.exec(slug)!;
    const dirId = Number(m[1]);
    const actId = Number(m[2]);
    if (!Number.isInteger(dirId) || !Number.isInteger(actId) || dirId === actId) return null;

    const dirPerson = db
      .prepare(`SELECT id, name_zh, name_original, profile_path FROM people WHERE id = ?`)
      .get(dirId) as { id: number; name_zh: string | null; name_original: string; profile_path: string | null } | undefined;
    const actPerson = db
      .prepare(`SELECT id, name_zh, name_original, profile_path FROM people WHERE id = ?`)
      .get(actId) as { id: number; name_zh: string | null; name_original: string; profile_path: string | null } | undefined;
    if (!dirPerson || !actPerson) return null;

    const rows = db
      .prepare(
        `SELECT d.media_id
         FROM media_credits d
         JOIN media_credits a
           ON a.media_id = d.media_id
          AND a.role_type = 'cast'
          AND a.display_order <= 5
          AND a.person_id != d.person_id
         WHERE d.role_type = 'director'
           AND d.person_id = ?
           AND a.person_id = ?`
      )
      .all(dirId, actId) as { media_id: number }[];
    if (rows.length === 0) return null;

    matched = rows
      .map((r) => mediaById.get(Number(r.media_id)))
      .filter((item): item is LiteDiscoverMedia => Boolean(item));
    if (matched.length === 0) return null;

    const dirName = dirPerson.name_zh || dirPerson.name_original;
    const actName = actPerson.name_zh || actPerson.name_original;
    kind = 'duo';
    kickerZh = '黄金搭档';
    kickerEn = 'Frequent Duo';
    titleZh = `${dirName} × ${actName}`;
    titleEn = `${dirPerson.name_original} × ${actPerson.name_original}`;
    descriptionZh = `${dirName}与${actName}在本地片库中共同收录的 ${matched.length} 部合作作品，按上映年份排序。`;
    descriptionEn = `${matched.length} archived collaborations between ${dirPerson.name_original} and ${actPerson.name_original}.`;
    defaultView = 'timeline';
    catalogFallbackUrl = `/people/${dirPerson.id}`;
    duoMeta = {
      director: {
        id: dirPerson.id,
        nameZh: dirPerson.name_zh,
        nameOriginal: dirPerson.name_original,
        profileUrl: mediaUrlFromPath(dirPerson.profile_path),
      },
      actor: {
        id: actPerson.id,
        nameZh: actPerson.name_zh,
        nameOriginal: actPerson.name_original,
        profileUrl: mediaUrlFromPath(actPerson.profile_path),
      },
    };
  } else {
    return null;
  }

  if (!kind || matched.length === 0) return null;

  // Choose banner backdrop before timeline re-ordering
  const bdPool = skipCanonicalBackdrop
    ? [...matched].sort((a, b) => b.rating - a.rating || b.vote_count - a.vote_count)
    : sortCanonical(matched, totalItems);
  const heroMedia = bdPool.find((item) => Boolean(item.backdrop_path)) ?? bdPool[0] ?? null;

  // Select top canonical slice first (so capped large timelines span every year evenly),
  // then arrange timeline views chronologically (release_year ASC)
  const canonicalPool = skipCanonicalBackdrop
    ? [...matched].sort((a, b) => b.rating - a.rating || b.vote_count - a.vote_count)
    : sortCanonical(matched, totalItems);
  const slicedPool = canonicalPool.slice(0, COLLECTION_ITEMS_CAP);
  const ordered =
    defaultView === 'timeline'
      ? [...slicedPool].sort(
          (a, b) =>
            (a.release_year ?? 9999) - (b.release_year ?? 9999) ||
            bayesianCanonicalScore(b) - bayesianCanonicalScore(a)
        )
      : slicedPool;

  const stats: DiscoverCollectionDetail['stats'] = {
    totalCount: matched.length,
    avgRating: avgOf(matched),
    yearRange: computeYearRange(matched),
  };
  const resolvedUserId = safeUserId(opts.userId) > 0 ? opts.userId! : null;
  if (resolvedUserId) {
    const watchedIds = loadWatchedIdSet(db, resolvedUserId);
    stats.watchedCount = countWatched(matched, watchedIds) ?? 0;
  }

  const items = hydrateIdsInOrder(
    db,
    ordered.map((m) => m.id),
    resolvedUserId
  );
  const awardsByMediaId = loadAwardsSummaryForItems(db, items);

  const detail: DiscoverCollectionDetail = {
    slug,
    kind,
    kickerZh,
    kickerEn,
    titleZh,
    titleEn,
    descriptionZh,
    descriptionEn,
    defaultView,
    backdropUrl: mediaUrlFromPath(heroMedia?.backdrop_path ?? null),
    blurhash: heroMedia?.blurhash ?? null,
    dominantColor: heroMedia?.dominant_color ?? null,
    catalogFallbackUrl,
    stats,
    items,
  };
  if (awardsByMediaId) detail.awardsByMediaId = awardsByMediaId;
  if (duoMeta) detail.duo = duoMeta;
  return detail;
}
