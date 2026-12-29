import { Hono } from 'hono';
import type {
  DiscoverActorCard,
  DiscoverCollectionCard,
  DiscoverDirectorCard,
  DiscoverEraCard,
  DiscoverPayload,
  DiscoverSpotlight,
  DiscoverStudioCard,
} from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { mediaUrlFromPath, safeJsonArray } from '../db/mapper.js';
import { buildAwardsShowcase } from '../services/awards-showcase.js';

interface LiteMedia {
  id: number;
  media_type: 'movie' | 'tv';
  title_zh: string | null;
  title_original: string;
  release_year: number | null;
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

const STUDIO_META = new Map<string, { taglineZh: string; taglineEn: string; priority: number }>([
  ['HBO', { taglineZh: '精品美剧殿堂', taglineEn: 'Prestige Television', priority: 100 }],
  ['Marvel Studios', { taglineZh: '漫威电影宇宙', taglineEn: 'Cinematic Universe', priority: 98 }],
  ['Studio Ghibli', { taglineZh: '宫崎骏奇幻手绘', taglineEn: 'Hand-Drawn Wonder', priority: 96 }],
  ['A24', { taglineZh: '独立作者电影标杆', taglineEn: 'Modern Auteur Cinema', priority: 95 }],
  ['Syncopy', { taglineZh: '诺兰时空叙事工坊', taglineEn: "Christopher Nolan's Banner", priority: 94 }],
  ['Pixar', { taglineZh: '动画情感与想象力', taglineEn: 'Animated Storytelling', priority: 92 }],
  ['Apple TV', { taglineZh: '电影级原创剧集', taglineEn: 'Original Series', priority: 90 }],
  ['Apple TV+', { taglineZh: '电影级原创剧集', taglineEn: 'Original Series', priority: 90 }],
  ['Netflix', { taglineZh: '全球流媒体旗舰', taglineEn: 'Global Streaming Originals', priority: 86 }],
  ['Disney+', { taglineZh: '合家欢与幻想 IP', taglineEn: 'Worlds of Imagination', priority: 84 }],
  ['Warner Bros. Pictures', { taglineZh: '百年好莱坞巨制', taglineEn: 'Hollywood Classic Studio', priority: 82 }],
  ['Paramount Pictures', { taglineZh: '经典银幕与大片', taglineEn: 'Iconic Cinema', priority: 80 }],
  ['Legendary Pictures', { taglineZh: '史诗视效与怪兽宇宙', taglineEn: 'Epic Blockbusters', priority: 78 }],
  ['Prime Video', { taglineZh: '高燃原创与奇幻', taglineEn: 'Bold Originals', priority: 76 }],
  ['TOHO', { taglineZh: '日本国民电影厂牌', taglineEn: 'Japanese Cinema Icon', priority: 74 }],
  ['Universal Pictures', { taglineZh: '类型电影摇篮', taglineEn: 'Genre Defining Films', priority: 72 }],
  ['Columbia Pictures', { taglineZh: '跨世代商业与文艺', taglineEn: 'Enduring Stories', priority: 70 }],
  ['Lightstorm Entertainment', { taglineZh: '卡梅隆工业视效', taglineEn: "James Cameron's Studio", priority: 68 }],
  ['Warner Bros. Television', { taglineZh: '长寿口碑剧集工场', taglineEn: 'Classic TV Studio', priority: 64 }],
  ['Searchlight Pictures', { taglineZh: '颁奖季口碑佳作', taglineEn: 'Awards Season Cinema', priority: 62 }],
  ['DreamWorks Animation', { taglineZh: '幽默与冒险动画', taglineEn: 'Animated Adventures', priority: 60 }],
]);

// Generic corporate co-producers that clutter a studio curation wall
const IGNORED_STUDIOS = new Set([
  'Kevin Feige Productions',
  'Pascal Pictures',
  '101 Studios',
  'Bosque Ranch Productions',
  'MTV Entertainment Studios',
  'Pony Canyon',
  'Nippon Television Network Corporation',
]);

function avgOf(items: LiteMedia[]): number | null {
  const valid = items.filter((m) => m.rating > 0);
  if (valid.length === 0) return null;
  const sum = valid.reduce((acc, m) => acc + m.rating, 0);
  return Number((sum / valid.length).toFixed(1));
}

function pickBackdrop(items: LiteMedia[], used: Set<string>): LiteMedia | null {
  const withBd = items.filter((m) => Boolean(m.backdrop_path));
  const fresh = withBd.find((m) => !used.has(m.backdrop_path!));
  const picked = fresh ?? withBd[0] ?? null;
  if (picked?.backdrop_path) used.add(picked.backdrop_path);
  return picked;
}

function pickPosters(items: LiteMedia[], limit = 3): string[] {
  const out: string[] = [];
  for (const m of items) {
    if (out.length >= limit) break;
    const url = mediaUrlFromPath(m.poster_path);
    if (url && !out.includes(url)) out.push(url);
  }
  return out;
}

function displayTitle(m: LiteMedia): string {
  return m.title_zh || m.title_original;
}

export function createDiscoverRoutes(db: CineboxDb): Hono {
  const app = new Hono();

  app.get('/discover', (c) => {
    const rawItems = db
      .prepare(
        `SELECT id, media_type, title_zh, title_original, release_year, origin_country,
                source_tag, COALESCE(effective_rating, rating_imdb, rating_tmdb, 0) AS rating,
                vote_count, popularity, backdrop_path, poster_path, blurhash, dominant_color, studios_json
         FROM media_items
         ORDER BY COALESCE(effective_rating, rating_imdb, rating_tmdb, 0) DESC, popularity DESC`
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

    const mediaById = new Map<number, LiteMedia>();
    const allItems: LiteMedia[] = rawItems.map((r) => {
      const m: LiteMedia = {
        id: r.id,
        media_type: r.media_type,
        title_zh: r.title_zh,
        title_original: r.title_original,
        release_year: r.release_year,
        origin_country: r.origin_country,
        source_tag: r.source_tag,
        rating: Number(r.rating || 0),
        vote_count: Number(r.vote_count || 0),
        popularity: Number(r.popularity || 0),
        backdrop_path: r.backdrop_path,
        poster_path: r.poster_path,
        blurhash: r.blurhash,
        dominant_color: r.dominant_color,
        studios: safeJsonArray(r.studios_json),
        genres: genresMap.get(r.id) ?? [],
      };
      mediaById.set(m.id, m);
      return m;
    });

    const usedBackdrops = new Set<string>();

    // 1. Curated theme shelves
    const collectionDefs: {
      id: string;
      kickerZh: string;
      kickerEn: string;
      titleZh: string;
      titleEn: string;
      targetUrl: string;
      match: (m: LiteMedia) => boolean;
      sortBy?: (a: LiteMedia, b: LiteMedia) => number;
    }[] = [
      {
        id: 'hall_of_fame',
        kickerZh: '高分殿堂',
        kickerEn: 'Hall of Fame',
        titleZh: '8.0+ 影史殿堂',
        titleEn: 'Rated 8.0+ Masterpieces',
        targetUrl: '/catalog?minRating=8&sort=rating',
        match: (m) => m.rating >= 8.0 && m.vote_count >= 100,
      },
      {
        id: 'trending_now',
        kickerZh: '当季焦点',
        kickerEn: 'Now Playing',
        titleZh: '近期热映与口碑新剧',
        titleEn: 'Trending Releases & Series',
        targetUrl: '/catalog?section=trending&sort=popularity',
        match: (m) => m.source_tag === 'trending',
        sortBy: (a, b) => b.popularity - a.popularity,
      },
      {
        id: 'chinese_peaks',
        kickerZh: '华语精选',
        kickerEn: 'Chinese Cinema',
        titleZh: '华语影坛高光时刻',
        titleEn: 'Peak Chinese Cinema',
        targetUrl: '/catalog?region=chinese&sort=rating',
        match: (m) => m.origin_country === 'CN' || m.origin_country === 'HK' || m.origin_country === 'TW',
      },
      {
        id: 'japanese_masters',
        kickerZh: '东瀛影像',
        kickerEn: 'Japan',
        titleZh: '日本动画与名家电影',
        titleEn: 'Japanese Anime & Auteurs',
        targetUrl: '/catalog?region=jp&sort=rating',
        match: (m) => m.origin_country === 'JP',
      },
      {
        id: 'golden_era',
        kickerZh: '胶片记忆',
        kickerEn: 'Golden Era',
        titleZh: '2000 年代黄金时代',
        titleEn: 'The Golden 2000s',
        targetUrl: '/catalog?yearStop=2000s&sort=rating',
        match: (m) => m.release_year !== null && m.release_year >= 2000 && m.release_year <= 2009,
      },
      {
        id: 'scifi_worlds',
        kickerZh: '未来异想',
        kickerEn: 'Sci-Fi',
        titleZh: '硬核科幻与星辰大海',
        titleEn: 'Visionary Sci-Fi Worlds',
        targetUrl: '/catalog?genre=scifi&sort=rating',
        match: (m) => m.genres.includes('scifi'),
      },
      {
        id: 'crime_mindgames',
        kickerZh: '悬疑博弈',
        kickerEn: 'Crime & Mystery',
        titleZh: '烧脑犯罪与暗黑悬疑',
        titleEn: 'Crime & Psychological Thrills',
        targetUrl: '/catalog?genre=crime&sort=rating',
        match: (m) => m.genres.includes('crime'),
      },
      {
        id: 'prestige_tv',
        kickerZh: '长剧入坑',
        kickerEn: 'Prestige TV',
        titleZh: '高分口碑神剧榜',
        titleEn: 'Essential Rated Series',
        targetUrl: '/catalog?type=tv&minRating=8&sort=rating',
        match: (m) => m.media_type === 'tv' && m.rating >= 8.0,
      },
    ];

    const collections: DiscoverCollectionCard[] = [];
    for (const def of collectionDefs) {
      const matched = allItems.filter(def.match);
      if (matched.length < 3) continue;
      if (def.sortBy) matched.sort(def.sortBy);
      const bd = pickBackdrop(matched, usedBackdrops);
      collections.push({
        id: def.id,
        kickerZh: def.kickerZh,
        kickerEn: def.kickerEn,
        titleZh: def.titleZh,
        titleEn: def.titleEn,
        count: matched.length,
        avgRating: avgOf(matched),
        backdropUrl: mediaUrlFromPath(bd?.backdrop_path ?? null),
        blurhash: bd?.blurhash ?? null,
        dominantColor: bd?.dominant_color ?? null,
        targetUrl: def.targetUrl,
        previewPosters: pickPosters(matched, 3),
      });
    }

    // 2. Studios & Networks showcase
    const studioMap = new Map<string, LiteMedia[]>();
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
    const studioCandidates = [...studioMap.entries()]
      .filter(([name, items]) => {
        if (IGNORED_STUDIOS.has(name)) return false;
        const curated = STUDIO_META.has(name);
        return curated ? items.length >= 2 : items.length >= 4;
      })
      .sort(([nameA, itemsA], [nameB, itemsB]) => {
        const prioA = STUDIO_META.get(nameA)?.priority ?? 0;
        const prioB = STUDIO_META.get(nameB)?.priority ?? 0;
        const scoreA = itemsA.length * 6 + prioA * 0.35;
        const scoreB = itemsB.length * 6 + prioB * 0.35;
        return scoreB - scoreA;
      })
      .slice(0, 12);

    const studios: DiscoverStudioCard[] = studioCandidates.map(([name, items]) => {
      const meta = STUDIO_META.get(name);
      const bd = pickBackdrop(items, usedBackdrops);
      return {
        name,
        taglineZh: meta?.taglineZh ?? null,
        taglineEn: meta?.taglineEn ?? null,
        count: items.length,
        avgRating: avgOf(items),
        backdropUrl: mediaUrlFromPath(bd?.backdrop_path ?? null),
        blurhash: bd?.blurhash ?? null,
        dominantColor: bd?.dominant_color ?? null,
        previewPosters: pickPosters(items, 3),
      };
    });

    // 3. Directors auteur showcase
    const directorRows = db
      .prepare(
        `SELECT p.id, p.name_zh, p.name_original, p.profile_path, p.biography,
                GROUP_CONCAT(DISTINCT mc.media_id) AS media_ids,
                COUNT(DISTINCT mc.media_id) AS works_count
         FROM people p
         JOIN media_credits mc ON mc.person_id = p.id AND mc.role_type = 'director'
         GROUP BY p.id
         HAVING works_count >= 1
         ORDER BY works_count DESC, p.id ASC
         LIMIT 40`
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

    const directorCardsScored = directorRows.map((d) => {
      const ids = String(d.media_ids || '')
        .split(',')
        .map((x) => Number(x))
        .filter((n) => Number.isFinite(n));
      const works = ids
        .map((id) => mediaById.get(id))
        .filter((m): m is LiteMedia => Boolean(m))
        .sort((a, b) => b.rating - a.rating || b.popularity - a.popularity);
      const avg = avgOf(works);
      const bd = works.find((w) => Boolean(w.backdrop_path)) ?? null;
      return {
        score: works.length * 10 + (avg ?? 0) + (d.profile_path ? 3 : 0),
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
          previewPosters: pickPosters(works, 3),
        } satisfies DiscoverDirectorCard,
      };
    });

    const directors = directorCardsScored
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((x) => x.card);

    // 4. Featured cast filmstrip
    const actorRows = db
      .prepare(
        `SELECT p.id, p.name_zh, p.name_original, p.profile_path,
                GROUP_CONCAT(DISTINCT mc.media_id) AS media_ids,
                COUNT(DISTINCT mc.media_id) AS works_count
         FROM people p
         JOIN media_credits mc ON mc.person_id = p.id AND mc.role_type = 'cast'
         WHERE p.profile_path IS NOT NULL
         GROUP BY p.id
         HAVING works_count >= 2
         ORDER BY works_count DESC, p.id ASC
         LIMIT 24`
      )
      .all() as {
      id: number;
      name_zh: string | null;
      name_original: string;
      profile_path: string | null;
      media_ids: string;
      works_count: number;
    }[];

    const actors: DiscoverActorCard[] = actorRows.slice(0, 16).map((a) => {
      const works = String(a.media_ids || '')
        .split(',')
        .map((x) => mediaById.get(Number(x)))
        .filter((m): m is LiteMedia => Boolean(m))
        .sort((x, y) => y.rating - x.rating || y.popularity - x.popularity);
      return {
        id: a.id,
        nameZh: a.name_zh,
        nameOriginal: a.name_original,
        profileUrl: mediaUrlFromPath(a.profile_path),
        worksCount: works.length,
        topTitles: works.slice(0, 2).map(displayTitle),
      };
    });

    // 5. Era filmstrip
    const eraDefs = [
      { key: '2025', labelZh: '最新佳作', labelEn: 'Latest', subtitleZh: '2024 – 至今', subtitleEn: '2024 – Now', min: 2024, max: 2099 },
      { key: '2020s', labelZh: '2020s', labelEn: '2020s', subtitleZh: '流媒体新浪潮', subtitleEn: 'Streaming Era', min: 2020, max: 2023 },
      { key: '2010s', labelZh: '2010s', labelEn: '2010s', subtitleZh: '视效与作者并行', subtitleEn: 'Modern Classics', min: 2010, max: 2019 },
      { key: '2000s', labelZh: '2000s', labelEn: '2000s', subtitleZh: '千禧黄金十年', subtitleEn: 'Millennium Gold', min: 2000, max: 2009 },
      { key: '1990s', labelZh: '1990s', labelEn: '1990s', subtitleZh: '影史神作爆发期', subtitleEn: 'Iconic 90s', min: 1990, max: 1999 },
      { key: 'pre1990', labelZh: '经典胶片', labelEn: 'Classic', subtitleZh: '1990 年以前', subtitleEn: 'Pre-1990', min: 1900, max: 1989 },
    ];
    const eraUsed = new Set<string>();
    const eras: DiscoverEraCard[] = eraDefs
      .map((def) => {
        const matched = allItems.filter(
          (m) => m.release_year !== null && m.release_year >= def.min && m.release_year <= def.max
        );
        if (matched.length === 0) return null;
        const bd = pickBackdrop(matched, eraUsed);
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
        } satisfies DiscoverEraCard;
      })
      .filter((x): x is DiscoverEraCard => x !== null);

    // 6. Editorial Spotlights (up to 4 hero slides combining auteur, studio & curated theme)
    const spotlights: DiscoverSpotlight[] = [];
    const topDir = directors.find((d) => d.backdropUrl && d.worksCount >= 3);
    if (topDir) {
      spotlights.push({
        id: `dir-${topDir.id}`,
        kickerZh: '大师专题',
        kickerEn: 'Auteur Focus',
        titleZh: topDir.nameZh || topDir.nameOriginal,
        titleEn: topDir.nameOriginal,
        subtitle: topDir.biography
          ? topDir.biography.slice(0, 96) + (topDir.biography.length > 96 ? '…' : '')
          : `收录代表作：${topDir.topTitles.map((t) => `《${t}》`).join(' ')}`,
        count: topDir.worksCount,
        avgRating: topDir.avgRating,
        backdropUrl: topDir.backdropUrl,
        blurhash: topDir.blurhash,
        dominantColor: topDir.dominantColor,
        targetUrl: `/people/${topDir.id}`,
        previewPosters: topDir.previewPosters,
      });
    }

    const featuredStudio =
      studios.find((s) => s.name === 'HBO' && s.backdropUrl) ??
      studios.find((s) => s.name === 'Studio Ghibli' && s.backdropUrl) ??
      studios.find((s) => s.backdropUrl);
    if (featuredStudio) {
      spotlights.push({
        id: `studio-${featuredStudio.name}`,
        kickerZh: '王牌厂牌',
        kickerEn: 'Studio Spotlight',
        titleZh: featuredStudio.name,
        titleEn: featuredStudio.taglineEn || 'Featured Studio',
        subtitle: featuredStudio.taglineZh
          ? `${featuredStudio.taglineZh} · 精选 ${featuredStudio.count} 部高分代表作`
          : `精选收录 ${featuredStudio.count} 部代表作品`,
        count: featuredStudio.count,
        avgRating: featuredStudio.avgRating,
        backdropUrl: featuredStudio.backdropUrl,
        blurhash: featuredStudio.blurhash,
        dominantColor: featuredStudio.dominantColor,
        targetUrl: `/catalog?studio=${encodeURIComponent(featuredStudio.name)}&sort=rating`,
        previewPosters: featuredStudio.previewPosters,
      });
    }

    const hof = collections.find((col) => col.id === 'hall_of_fame');
    if (hof) {
      spotlights.push({
        id: `col-${hof.id}`,
        kickerZh: '殿堂策展',
        kickerEn: 'Curated Collection',
        titleZh: hof.titleZh,
        titleEn: hof.titleEn,
        subtitle: '横跨电影与剧集的口碑巅峰之作，每一部都值得反复重温。',
        count: hof.count,
        avgRating: hof.avgRating,
        backdropUrl: hof.backdropUrl,
        blurhash: hof.blurhash,
        dominantColor: hof.dominantColor,
        targetUrl: hof.targetUrl,
        previewPosters: hof.previewPosters,
      });
    }

    const secondDir = directors.find((d) => d.id !== topDir?.id && d.backdropUrl && d.worksCount >= 3);
    if (secondDir) {
      spotlights.push({
        id: `dir-${secondDir.id}`,
        kickerZh: '导演志',
        kickerEn: 'Director Retrospective',
        titleZh: secondDir.nameZh || secondDir.nameOriginal,
        titleEn: secondDir.nameOriginal,
        subtitle: secondDir.biography
          ? secondDir.biography.slice(0, 96) + (secondDir.biography.length > 96 ? '…' : '')
          : `收录代表作：${secondDir.topTitles.map((t) => `《${t}》`).join(' ')}`,
        count: secondDir.worksCount,
        avgRating: secondDir.avgRating,
        backdropUrl: secondDir.backdropUrl,
        blurhash: secondDir.blurhash,
        dominantColor: secondDir.dominantColor,
        targetUrl: `/people/${secondDir.id}`,
        previewPosters: secondDir.previewPosters,
      });
    }

    const awardsShowcase = buildAwardsShowcase(db);

    const payload: DiscoverPayload = {
      spotlights,
      collections,
      studios,
      directors,
      actors,
      eras,
      awardsShowcase,
      stats: {
        totalItems: allItems.length,
        totalStudios,
        totalDirectors,
      },
    };
    return c.json(payload);
  });

  return app;
}
