export interface GenreDef {
  key: string;
  labelZh: string;
  labelEn: string;
  accentFrom: string;
  accentTo: string;
  order: number;
}

export const GENRE_DEFS: GenreDef[] = [
  { key: 'scifi', labelZh: '科幻', labelEn: 'Sci-Fi', accentFrom: '#16354d', accentTo: '#0c1622', order: 1 },
  { key: 'mystery', labelZh: '悬疑', labelEn: 'Mystery', accentFrom: '#232946', accentTo: '#0f121f', order: 2 },
  { key: 'action', labelZh: '动作', labelEn: 'Action', accentFrom: '#3d241c', accentTo: '#161112', order: 3 },
  { key: 'drama', labelZh: '剧情', labelEn: 'Drama', accentFrom: '#2d2638', accentTo: '#12101a', order: 4 },
  { key: 'crime', labelZh: '犯罪', labelEn: 'Crime', accentFrom: '#2f1f27', accentTo: '#120f14', order: 5 },
  { key: 'animation', labelZh: '动画', labelEn: 'Animation', accentFrom: '#213a3a', accentTo: '#0f191b', order: 6 },
  { key: 'documentary', labelZh: '纪录', labelEn: 'Documentary', accentFrom: '#2e3326', accentTo: '#141712', order: 7 },
  { key: 'thriller', labelZh: '惊悚', labelEn: 'Thriller', accentFrom: '#2b222a', accentTo: '#110d13', order: 8 },
  { key: 'comedy', labelZh: '喜剧', labelEn: 'Comedy', accentFrom: '#3d3420', accentTo: '#17150f', order: 9 },
  { key: 'fantasy', labelZh: '奇幻', labelEn: 'Fantasy', accentFrom: '#2b2344', accentTo: '#110f1d', order: 10 },
  { key: 'horror', labelZh: '恐怖', labelEn: 'Horror', accentFrom: '#38191e', accentTo: '#140c0f', order: 11 },
  { key: 'romance', labelZh: '爱情', labelEn: 'Romance', accentFrom: '#3e2330', accentTo: '#171015', order: 12 },
  { key: 'war', labelZh: '战争', labelEn: 'War', accentFrom: '#312f28', accentTo: '#141411', order: 13 },
  { key: 'family', labelZh: '家庭', labelEn: 'Family', accentFrom: '#24343f', accentTo: '#11161c', order: 14 },
];

export const GENRE_MAP = new Map(GENRE_DEFS.map((g) => [g.key, g]));

/**
 * Normalize TMDB Movie & TV genre IDs into unified Cinebox genre keys.
 * Handles composite TV genres like 10765 (Sci-Fi & Fantasy) and 10759 (Action & Adventure).
 */
export function normalizeTmdbGenres(
  genreIds: number[],
  mediaType: 'movie' | 'tv'
): string[] {
  const out = new Set<string>();
  for (const id of genreIds) {
    if (mediaType === 'movie') {
      switch (id) {
        case 878: out.add('scifi'); break;
        case 9648: out.add('mystery'); break;
        case 28:
        case 12: out.add('action'); break;
        case 18:
        case 36: out.add('drama'); break;
        case 80: out.add('crime'); break;
        case 16: out.add('animation'); break;
        case 99: out.add('documentary'); break;
        case 53: out.add('thriller'); break;
        case 35: out.add('comedy'); break;
        case 14: out.add('fantasy'); break;
        case 27: out.add('horror'); break;
        case 10749: out.add('romance'); break;
        case 10752: out.add('war'); break;
        case 10751: out.add('family'); break;
        default: break;
      }
    } else {
      switch (id) {
        case 10765:
          out.add('scifi');
          out.add('fantasy');
          break;
        case 10759:
          out.add('action');
          break;
        case 10768:
          out.add('war');
          out.add('drama');
          break;
        case 9648: out.add('mystery'); break;
        case 18: out.add('drama'); break;
        case 80: out.add('crime'); break;
        case 16: out.add('animation'); break;
        case 99: out.add('documentary'); break;
        case 35: out.add('comedy'); break;
        case 10751:
        case 10762: out.add('family'); break;
        default: break;
      }
    }
  }
  return Array.from(out);
}

export interface ProviderDef {
  key: string;
  label: string;
  shortLabel: string;
  dotColor: string;
  tmdbIds: number[];
  tmdbNetworkIds: number[];
}

export const PROVIDER_DEFS: ProviderDef[] = [
  { key: 'netflix', label: 'Netflix', shortLabel: 'Netflix', dotColor: '#E50914', tmdbIds: [8, 1796], tmdbNetworkIds: [213] },
  { key: 'apple_tv_plus', label: 'Apple TV+', shortLabel: 'Apple TV+', dotColor: '#E5E7EB', tmdbIds: [350, 2], tmdbNetworkIds: [2552] },
  { key: 'max', label: 'HBO Max', shortLabel: 'HBO Max', dotColor: '#60A5FA', tmdbIds: [1899, 384], tmdbNetworkIds: [49, 3186] },
  { key: 'prime_video', label: 'Prime Video', shortLabel: 'Prime', dotColor: '#38BDF8', tmdbIds: [9, 119], tmdbNetworkIds: [1024] },
  { key: 'disney_plus', label: 'Disney+', shortLabel: 'Disney+', dotColor: '#3B82F6', tmdbIds: [337], tmdbNetworkIds: [2739] },
  { key: 'hulu', label: 'Hulu', shortLabel: 'Hulu', dotColor: '#34D399', tmdbIds: [15], tmdbNetworkIds: [453] },
  { key: 'paramount_plus', label: 'Paramount+', shortLabel: 'Paramount+', dotColor: '#818CF8', tmdbIds: [531], tmdbNetworkIds: [4330] },
  { key: 'peacock', label: 'Peacock', shortLabel: 'Peacock', dotColor: '#FBBF24', tmdbIds: [386], tmdbNetworkIds: [3353] },
];

export const PROVIDER_MAP = new Map(PROVIDER_DEFS.map((p) => [p.key, p]));

export function normalizeTmdbProviderId(providerId: number): string | null {
  for (const def of PROVIDER_DEFS) {
    if (def.tmdbIds.includes(providerId)) return def.key;
  }
  return null;
}

export function normalizeTmdbNetworkId(networkId: number): string | null {
  for (const def of PROVIDER_DEFS) {
    if (def.tmdbNetworkIds.includes(networkId)) return def.key;
  }
  return null;
}

export interface YearRulerStop {
  key: string;
  labelZh: string;
  labelEn: string;
  minYear: number | null;
  maxYear: number | null;
  major?: boolean;
}

export const YEAR_RULER_STOPS: YearRulerStop[] = [
  { key: 'all', labelZh: '全部', labelEn: 'All', minYear: null, maxYear: null, major: true },
  { key: 'pre1990', labelZh: '80s及更早', labelEn: '≤1989', minYear: 1900, maxYear: 1989, major: true },
  { key: '1990s', labelZh: '90s', labelEn: '90s', minYear: 1990, maxYear: 1999, major: true },
  { key: '2000s', labelZh: '2000s', labelEn: '00s', minYear: 2000, maxYear: 2009, major: true },
  { key: '2010_2016', labelZh: '2010–16', labelEn: '10–16', minYear: 2010, maxYear: 2016, major: true },
  { key: '2017', labelZh: '2017', labelEn: '2017', minYear: 2017, maxYear: 2017 },
  { key: '2018', labelZh: '2018', labelEn: '2018', minYear: 2018, maxYear: 2018, major: true },
  { key: '2019', labelZh: '2019', labelEn: '2019', minYear: 2019, maxYear: 2019 },
  { key: '2020', labelZh: '2020', labelEn: '2020', minYear: 2020, maxYear: 2020, major: true },
  { key: '2021', labelZh: '2021', labelEn: '2021', minYear: 2021, maxYear: 2021 },
  { key: '2022', labelZh: '2022', labelEn: '2022', minYear: 2022, maxYear: 2022, major: true },
  { key: '2023', labelZh: '2023', labelEn: '2023', minYear: 2023, maxYear: 2023 },
  { key: '2024', labelZh: '2024', labelEn: '2024', minYear: 2024, maxYear: 2024, major: true },
  { key: '2025', labelZh: '2025', labelEn: '2025', minYear: 2025, maxYear: 2025 },
  { key: '2026', labelZh: '2026', labelEn: '2026', minYear: 2026, maxYear: 2026, major: true },
];

export const YEAR_STOP_MAP = new Map(YEAR_RULER_STOPS.map((s) => [s.key, s]));

export interface RegionDef {
  key: string;
  labelZh: string;
  labelEn: string;
  countries: string[];
}

export const REGION_DEFS: RegionDef[] = [
  { key: 'all', labelZh: '全部地区', labelEn: 'All Regions', countries: [] },
  { key: 'chinese', labelZh: '华语', labelEn: 'Chinese', countries: ['CN', 'HK', 'TW'] },
  { key: 'us', labelZh: '美国', labelEn: 'USA', countries: ['US'] },
  { key: 'jp', labelZh: '日本', labelEn: 'Japan', countries: ['JP'] },
  { key: 'kr', labelZh: '韩国', labelEn: 'Korea', countries: ['KR'] },
  { key: 'gb', labelZh: '英国', labelEn: 'UK', countries: ['GB'] },
  {
    key: 'eu',
    labelZh: '欧洲',
    labelEn: 'Europe',
    countries: ['FR', 'DE', 'IT', 'ES', 'SE', 'NO', 'DK', 'IE', 'IS', 'NL', 'BE', 'PL', 'CH', 'AT', 'CZ', 'FI'],
  },
  { key: 'other', labelZh: '其他地区', labelEn: 'Other', countries: [] },
];

export const REGION_MAP = new Map(REGION_DEFS.map((r) => [r.key, r]));
export const CORE_REGION_COUNTRIES = REGION_DEFS.flatMap((r) => r.countries);

export function getGenreLabel(key: string, lang: 'zh' | 'en'): string {
  const def = GENRE_MAP.get(key);
  if (!def) return key;
  return lang === 'zh' ? def.labelZh : def.labelEn;
}

export type AwardBody = 'oscars' | 'emmys' | 'golden_globes';
export const AWARD_BODIES: readonly AwardBody[] = ['oscars', 'emmys', 'golden_globes'] as const;
export type AwardCategoryGroup = 'top' | 'acting_directing' | 'feature' | 'craft';
export type AwardCuratedTagKey = 'sweep' | 'biggest_snub' | 'indie_miracle' | 'non_english';

export interface AwardCategoryDef {
  key: string;
  nameZh: string;
  nameEn: string;
  group: AwardCategoryGroup;
  order: number;
  isPortraitSlot?: boolean;
  isChronicleFilter?: boolean;
  track?: string;
  mediaType?: 'movie' | 'tv';
  allowMultiplePerTitle?: boolean;
  wikidataQids: string[];
}

export interface AwardBodyMeta {
  key: AwardBody;
  nameZh: string;
  fullNameZh: string;
  nameEn: string;
  fullNameEn: string;
  archiveTitleZh: string;
  archiveTitleEn: string;
  defaultMediaType: 'movie' | 'tv' | null;
  topCategoryKeys: readonly string[];
  estimateCeremonyNumber: (year: number) => number;
  categories: readonly AwardCategoryDef[];
}

export const OSCAR_CATEGORIES: AwardCategoryDef[] = [
  {
    key: 'best_picture',
    nameZh: '最佳影片',
    nameEn: 'Best Picture',
    group: 'top',
    order: 1,
    isChronicleFilter: true,
    wikidataQids: ['Q102427'],
  },
  {
    key: 'best_director',
    nameZh: '最佳导演',
    nameEn: 'Best Director',
    group: 'acting_directing',
    order: 2,
    isPortraitSlot: true,
    isChronicleFilter: true,
    wikidataQids: ['Q103360'],
  },
  {
    key: 'best_actor',
    nameZh: '最佳男主角',
    nameEn: 'Best Actor',
    group: 'acting_directing',
    order: 3,
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q103916'],
  },
  {
    key: 'best_actress',
    nameZh: '最佳女主角',
    nameEn: 'Best Actress',
    group: 'acting_directing',
    order: 4,
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q103618'],
  },
  {
    key: 'best_supporting_actor',
    nameZh: '最佳男配角',
    nameEn: 'Best Supporting Actor',
    group: 'acting_directing',
    order: 5,
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q106291'],
  },
  {
    key: 'best_supporting_actress',
    nameZh: '最佳女配角',
    nameEn: 'Best Supporting Actress',
    group: 'acting_directing',
    order: 6,
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q106301'],
  },
  {
    key: 'best_animated_feature',
    nameZh: '最佳动画长片',
    nameEn: 'Best Animated Feature',
    group: 'feature',
    order: 7,
    isChronicleFilter: true,
    wikidataQids: ['Q106800'],
  },
  {
    key: 'best_international_feature',
    nameZh: '最佳国际影片',
    nameEn: 'Best International Feature',
    group: 'feature',
    order: 8,
    isChronicleFilter: true,
    wikidataQids: ['Q105304'],
  },
  {
    key: 'best_documentary_feature',
    nameZh: '最佳纪录长片',
    nameEn: 'Best Documentary Feature',
    group: 'feature',
    order: 9,
    wikidataQids: ['Q111332'],
  },
  {
    key: 'best_original_screenplay',
    nameZh: '最佳原创剧本',
    nameEn: 'Best Original Screenplay',
    group: 'craft',
    order: 10,
    wikidataQids: ['Q41417'],
  },
  {
    key: 'best_adapted_screenplay',
    nameZh: '最佳改编剧本',
    nameEn: 'Best Adapted Screenplay',
    group: 'craft',
    order: 11,
    wikidataQids: ['Q107258'],
  },
  {
    key: 'best_cinematography',
    nameZh: '最佳摄影',
    nameEn: 'Best Cinematography',
    group: 'craft',
    order: 12,
    isChronicleFilter: true,
    wikidataQids: ['Q131520'],
  },
  {
    key: 'best_film_editing',
    nameZh: '最佳剪辑',
    nameEn: 'Best Film Editing',
    group: 'craft',
    order: 13,
    wikidataQids: ['Q281939'],
  },
  {
    key: 'best_original_score',
    nameZh: '最佳原创配乐',
    nameEn: 'Best Original Score',
    group: 'craft',
    order: 14,
    wikidataQids: ['Q488651', 'Q22235329', 'Q22235305'],
  },
  {
    key: 'best_original_song',
    nameZh: '最佳原创歌曲',
    nameEn: 'Best Original Song',
    group: 'craft',
    order: 15,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q112243'],
  },
  {
    key: 'best_production_design',
    nameZh: '最佳艺术指导',
    nameEn: 'Best Production Design',
    group: 'craft',
    order: 16,
    wikidataQids: ['Q277751'],
  },
  {
    key: 'best_costume_design',
    nameZh: '最佳服装设计',
    nameEn: 'Best Costume Design',
    group: 'craft',
    order: 17,
    wikidataQids: ['Q277536'],
  },
  {
    key: 'best_makeup_hairstyling',
    nameZh: '最佳化妆与发型',
    nameEn: 'Best Makeup and Hairstyling',
    group: 'craft',
    order: 18,
    wikidataQids: ['Q487136'],
  },
  {
    key: 'best_sound',
    nameZh: '最佳音效',
    nameEn: 'Best Sound',
    group: 'craft',
    order: 19,
    wikidataQids: ['Q830079', 'Q488645'],
  },
  {
    key: 'best_visual_effects',
    nameZh: '最佳视觉效果',
    nameEn: 'Best Visual Effects',
    group: 'craft',
    order: 20,
    wikidataQids: ['Q393686'],
  },
  {
    key: 'best_casting',
    nameZh: '最佳选角',
    nameEn: 'Best Casting',
    group: 'craft',
    order: 21,
    wikidataQids: ['Q137423654'],
  },
];

export const OSCAR_CATEGORY_MAP = new Map(OSCAR_CATEGORIES.map((c) => [c.key, c]));
export const OSCAR_WIKIDATA_QID_MAP = new Map<string, AwardCategoryDef>();
for (const cat of OSCAR_CATEGORIES) {
  for (const qid of cat.wikidataQids) {
    OSCAR_WIKIDATA_QID_MAP.set(qid, cat);
  }
}
export const OSCAR_PORTRAIT_CATEGORIES = OSCAR_CATEGORIES.filter((c) => c.isPortraitSlot);
export const OSCAR_CHRONICLE_CATEGORIES = OSCAR_CATEGORIES.filter((c) => c.isChronicleFilter);

export type EmmyTrackKey = 'drama' | 'comedy' | 'limited';

export const EMMY_TRACKS: readonly {
  key: EmmyTrackKey;
  labelZh: string;
  shortZh: string;
  labelEn: string;
  shortEn: string;
  topCategoryKey: string;
  topBadgeEn: string;
}[] = [
  {
    key: 'drama',
    labelZh: '剧情类 Drama',
    shortZh: '剧情',
    labelEn: 'Drama',
    shortEn: 'Drama',
    topCategoryKey: 'best_drama_series',
    topBadgeEn: 'BEST DRAMA',
  },
  {
    key: 'comedy',
    labelZh: '喜剧类 Comedy',
    shortZh: '喜剧',
    labelEn: 'Comedy',
    shortEn: 'Comedy',
    topCategoryKey: 'best_comedy_series',
    topBadgeEn: 'BEST COMEDY',
  },
  {
    key: 'limited',
    labelZh: '限定剧 Limited',
    shortZh: '限定剧',
    labelEn: 'Limited',
    shortEn: 'Limited',
    topCategoryKey: 'best_limited_series',
    topBadgeEn: 'BEST LIMITED',
  },
] as const;

export const EMMY_CATEGORIES: AwardCategoryDef[] = [
  // Top 3 track series honors
  {
    key: 'best_drama_series',
    nameZh: '剧情类最佳剧集',
    nameEn: 'Outstanding Drama Series',
    group: 'top',
    order: 1,
    track: 'drama',
    mediaType: 'tv',
    isChronicleFilter: true,
    wikidataQids: ['Q989438'],
  },
  {
    key: 'best_comedy_series',
    nameZh: '喜剧类最佳剧集',
    nameEn: 'Outstanding Comedy Series',
    group: 'top',
    order: 2,
    track: 'comedy',
    mediaType: 'tv',
    isChronicleFilter: true,
    wikidataQids: ['Q2110156'],
  },
  {
    key: 'best_limited_series',
    nameZh: '最佳限定剧',
    nameEn: 'Outstanding Limited or Anthology Series',
    group: 'top',
    order: 3,
    track: 'limited',
    mediaType: 'tv',
    isChronicleFilter: true,
    wikidataQids: ['Q20714679'],
  },
  // Drama acting & directing (Lead Actor -> Lead Actress -> Directing -> Supporting Actor -> Supporting Actress)
  {
    key: 'best_drama_actor',
    nameZh: '剧情类最佳男主角',
    nameEn: 'Lead Actor in a Drama Series',
    group: 'acting_directing',
    order: 4,
    track: 'drama',
    mediaType: 'tv',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q989439'],
  },
  {
    key: 'best_drama_actress',
    nameZh: '剧情类最佳女主角',
    nameEn: 'Lead Actress in a Drama Series',
    group: 'acting_directing',
    order: 5,
    track: 'drama',
    mediaType: 'tv',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q989445'],
  },
  {
    key: 'best_drama_directing',
    nameZh: '剧情类最佳导演',
    nameEn: 'Directing for a Drama Series',
    group: 'acting_directing',
    order: 6,
    track: 'drama',
    mediaType: 'tv',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q583972'],
  },
  {
    key: 'best_drama_supporting_actor',
    nameZh: '剧情类最佳男配角',
    nameEn: 'Supporting Actor in a Drama Series',
    group: 'acting_directing',
    order: 7,
    track: 'drama',
    mediaType: 'tv',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q1286639'],
  },
  {
    key: 'best_drama_supporting_actress',
    nameZh: '剧情类最佳女配角',
    nameEn: 'Supporting Actress in a Drama Series',
    group: 'acting_directing',
    order: 8,
    track: 'drama',
    mediaType: 'tv',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q1285504'],
  },
  // Comedy acting & directing
  {
    key: 'best_comedy_actor',
    nameZh: '喜剧类最佳男主角',
    nameEn: 'Lead Actor in a Comedy Series',
    group: 'acting_directing',
    order: 9,
    track: 'comedy',
    mediaType: 'tv',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q989442'],
  },
  {
    key: 'best_comedy_actress',
    nameZh: '喜剧类最佳女主角',
    nameEn: 'Lead Actress in a Comedy Series',
    group: 'acting_directing',
    order: 10,
    track: 'comedy',
    mediaType: 'tv',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q1287335'],
  },
  {
    key: 'best_comedy_directing',
    nameZh: '喜剧类最佳导演',
    nameEn: 'Directing for a Comedy Series',
    group: 'acting_directing',
    order: 11,
    track: 'comedy',
    mediaType: 'tv',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q1277961'],
  },
  {
    key: 'best_comedy_supporting_actor',
    nameZh: '喜剧类最佳男配角',
    nameEn: 'Supporting Actor in a Comedy Series',
    group: 'acting_directing',
    order: 12,
    track: 'comedy',
    mediaType: 'tv',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q1285970'],
  },
  {
    key: 'best_comedy_supporting_actress',
    nameZh: '喜剧类最佳女配角',
    nameEn: 'Supporting Actress in a Comedy Series',
    group: 'acting_directing',
    order: 13,
    track: 'comedy',
    mediaType: 'tv',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q989450'],
  },
  // Limited acting & directing
  {
    key: 'best_limited_actor',
    nameZh: '限定剧最佳男主角',
    nameEn: 'Lead Actor in a Limited Series',
    group: 'acting_directing',
    order: 14,
    track: 'limited',
    mediaType: 'tv',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q989453', 'Q107548735'],
  },
  {
    key: 'best_limited_actress',
    nameZh: '限定剧最佳女主角',
    nameEn: 'Lead Actress in a Limited Series',
    group: 'acting_directing',
    order: 15,
    track: 'limited',
    mediaType: 'tv',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q989447', 'Q107548733'],
  },
  {
    key: 'best_limited_directing',
    nameZh: '限定剧最佳导演',
    nameEn: 'Directing for a Limited Series',
    group: 'acting_directing',
    order: 16,
    track: 'limited',
    mediaType: 'tv',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q3403229'],
  },
  {
    key: 'best_limited_supporting_actor',
    nameZh: '限定剧最佳男配角',
    nameEn: 'Supporting Actor in a Limited Series',
    group: 'acting_directing',
    order: 17,
    track: 'limited',
    mediaType: 'tv',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q945887', 'Q107548713'],
  },
  {
    key: 'best_limited_supporting_actress',
    nameZh: '限定剧最佳女配角',
    nameEn: 'Supporting Actress in a Limited Series',
    group: 'acting_directing',
    order: 18,
    track: 'limited',
    mediaType: 'tv',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q989449', 'Q107548737'],
  },
  // Writing (first in the 16:9 craft row)
  {
    key: 'best_drama_writing',
    nameZh: '剧情类最佳编剧',
    nameEn: 'Writing for a Drama Series',
    group: 'craft',
    order: 19,
    track: 'drama',
    mediaType: 'tv',
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q3123491'],
  },
  {
    key: 'best_comedy_writing',
    nameZh: '喜剧类最佳编剧',
    nameEn: 'Writing for a Comedy Series',
    group: 'craft',
    order: 20,
    track: 'comedy',
    mediaType: 'tv',
    allowMultiplePerTitle: true,
    wikidataQids: ['Q3045762'],
  },
  {
    key: 'best_limited_writing',
    nameZh: '限定剧最佳编剧',
    nameEn: 'Writing for a Limited Series',
    group: 'craft',
    order: 21,
    track: 'limited',
    mediaType: 'tv',
    allowMultiplePerTitle: true,
    wikidataQids: ['Q3403230'],
  },
  // Guest acting (Creative Arts)
  {
    key: 'best_drama_guest_actor',
    nameZh: '剧情类最佳客串男演员',
    nameEn: 'Guest Actor in a Drama Series',
    group: 'craft',
    order: 22,
    track: 'drama',
    mediaType: 'tv',
    allowMultiplePerTitle: true,
    wikidataQids: ['Q2604800'],
  },
  {
    key: 'best_drama_guest_actress',
    nameZh: '剧情类最佳客串女演员',
    nameEn: 'Guest Actress in a Drama Series',
    group: 'craft',
    order: 23,
    track: 'drama',
    mediaType: 'tv',
    allowMultiplePerTitle: true,
    wikidataQids: ['Q3062632'],
  },
  {
    key: 'best_comedy_guest_actor',
    nameZh: '喜剧类最佳客串男演员',
    nameEn: 'Guest Actor in a Comedy Series',
    group: 'craft',
    order: 24,
    track: 'comedy',
    mediaType: 'tv',
    allowMultiplePerTitle: true,
    wikidataQids: ['Q530923'],
  },
  {
    key: 'best_comedy_guest_actress',
    nameZh: '喜剧类最佳客串女演员',
    nameEn: 'Guest Actress in a Comedy Series',
    group: 'craft',
    order: 25,
    track: 'comedy',
    mediaType: 'tv',
    allowMultiplePerTitle: true,
    wikidataQids: ['Q2981152'],
  },
  // General craft (shared across tracks)
  {
    key: 'best_cinematography',
    nameZh: '最佳摄影',
    nameEn: 'Outstanding Cinematography',
    group: 'craft',
    order: 26,
    mediaType: 'tv',
    wikidataQids: [],
  },
  {
    key: 'best_editing',
    nameZh: '最佳剪辑',
    nameEn: 'Outstanding Picture Editing',
    group: 'craft',
    order: 27,
    mediaType: 'tv',
    wikidataQids: ['Q24887148', 'Q30633707'],
  },
  {
    key: 'best_music_composition',
    nameZh: '最佳配乐',
    nameEn: 'Outstanding Music Composition',
    group: 'craft',
    order: 28,
    mediaType: 'tv',
    wikidataQids: ['Q7243508', 'Q17009259'],
  },
  {
    key: 'best_casting',
    nameZh: '最佳选角',
    nameEn: 'Outstanding Casting',
    group: 'craft',
    order: 29,
    mediaType: 'tv',
    wikidataQids: ['Q7243497'],
  },
  {
    key: 'best_production_design',
    nameZh: '最佳美术指导',
    nameEn: 'Outstanding Production Design',
    group: 'craft',
    order: 30,
    mediaType: 'tv',
    wikidataQids: [],
  },
  {
    key: 'best_costume_design',
    nameZh: '最佳服装设计',
    nameEn: 'Outstanding Costumes',
    group: 'craft',
    order: 31,
    mediaType: 'tv',
    wikidataQids: [],
  },
  {
    key: 'best_visual_effects',
    nameZh: '最佳视觉效果',
    nameEn: 'Outstanding Visual Effects',
    group: 'craft',
    order: 32,
    mediaType: 'tv',
    wikidataQids: ['Q7243513'],
  },
  {
    key: 'best_sound',
    nameZh: '最佳音效',
    nameEn: 'Outstanding Sound',
    group: 'craft',
    order: 33,
    mediaType: 'tv',
    wikidataQids: ['Q16254850'],
  },
];

export const EMMY_CATEGORY_MAP = new Map(EMMY_CATEGORIES.map((c) => [c.key, c]));
export const EMMY_WIKIDATA_QID_MAP = new Map<string, AwardCategoryDef>();
for (const cat of EMMY_CATEGORIES) {
  for (const qid of cat.wikidataQids) {
    EMMY_WIKIDATA_QID_MAP.set(qid, cat);
  }
}

export type GlobeTrackKey =
  | 'film_drama'
  | 'film_comedy'
  | 'tv_drama'
  | 'tv_comedy'
  | 'tv_limited';

export const GLOBE_TRACKS: readonly {
  key: GlobeTrackKey;
  mediaType: 'movie' | 'tv';
  labelZh: string;
  shortZh: string;
  labelEn: string;
  shortEn: string;
  topCategoryKey: string;
  topBadgeEn: string;
}[] = [
  {
    key: 'film_drama',
    mediaType: 'movie',
    labelZh: '电影 · 剧情片',
    shortZh: '剧情片',
    labelEn: 'Film Drama',
    shortEn: 'Drama',
    topCategoryKey: 'best_motion_picture_drama',
    topBadgeEn: 'BEST MOTION PICTURE — DRAMA',
  },
  {
    key: 'film_comedy',
    mediaType: 'movie',
    labelZh: '电影 · 音乐 / 喜剧',
    shortZh: '音乐 / 喜剧',
    labelEn: 'Film Musical/Comedy',
    shortEn: 'Musical/Comedy',
    topCategoryKey: 'best_motion_picture_musical_comedy',
    topBadgeEn: 'BEST MOTION PICTURE — MUSICAL OR COMEDY',
  },
  {
    key: 'tv_drama',
    mediaType: 'tv',
    labelZh: '剧集 · 剧情类',
    shortZh: '剧情类',
    labelEn: 'TV Drama',
    shortEn: 'Drama',
    topCategoryKey: 'best_tv_drama',
    topBadgeEn: 'BEST TELEVISION SERIES — DRAMA',
  },
  {
    key: 'tv_comedy',
    mediaType: 'tv',
    labelZh: '剧集 · 音乐 / 喜剧',
    shortZh: '音乐 / 喜剧',
    labelEn: 'TV Musical/Comedy',
    shortEn: 'Musical/Comedy',
    topCategoryKey: 'best_tv_comedy',
    topBadgeEn: 'BEST TELEVISION SERIES — MUSICAL OR COMEDY',
  },
  {
    key: 'tv_limited',
    mediaType: 'tv',
    labelZh: '剧集 · 限定剧',
    shortZh: '限定剧',
    labelEn: 'TV Limited',
    shortEn: 'Limited',
    topCategoryKey: 'best_tv_limited',
    topBadgeEn: 'BEST LIMITED SERIES OR TV MOVIE',
  },
] as const;

export const GOLDEN_GLOBE_CATEGORIES: AwardCategoryDef[] = [
  // Film Top (1-2)
  {
    key: 'best_motion_picture_drama',
    nameZh: '剧情片最佳影片',
    nameEn: 'Best Motion Picture – Drama',
    group: 'top',
    order: 1,
    mediaType: 'movie',
    track: 'film_drama',
    isChronicleFilter: true,
    wikidataQids: ['Q1011509'],
  },
  {
    key: 'best_motion_picture_musical_comedy',
    nameZh: '音乐/喜剧类最佳影片',
    nameEn: 'Best Motion Picture – Musical or Comedy',
    group: 'top',
    order: 2,
    mediaType: 'movie',
    track: 'film_comedy',
    isChronicleFilter: true,
    wikidataQids: ['Q670282'],
  },
  // Film Acting Portrait Corridor (3-8)
  {
    key: 'best_film_actor_drama',
    nameZh: '剧情片最佳男主角',
    nameEn: 'Best Actor – Drama',
    group: 'acting_directing',
    order: 3,
    mediaType: 'movie',
    track: 'film_drama',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q593098'],
  },
  {
    key: 'best_film_actress_drama',
    nameZh: '剧情片最佳女主角',
    nameEn: 'Best Actress – Drama',
    group: 'acting_directing',
    order: 4,
    mediaType: 'movie',
    track: 'film_drama',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q463085'],
  },
  {
    key: 'best_film_actor_comedy',
    nameZh: '音乐/喜剧类最佳男主角',
    nameEn: 'Best Actor – Musical or Comedy',
    group: 'acting_directing',
    order: 5,
    mediaType: 'movie',
    track: 'film_comedy',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q181883'],
  },
  {
    key: 'best_film_actress_comedy',
    nameZh: '音乐/喜剧类最佳女主角',
    nameEn: 'Best Actress – Musical or Comedy',
    group: 'acting_directing',
    order: 6,
    mediaType: 'movie',
    track: 'film_comedy',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q1011564'],
  },
  {
    key: 'best_film_supporting_actor',
    nameZh: '电影最佳男配角',
    nameEn: 'Best Supporting Actor – Motion Picture',
    group: 'acting_directing',
    order: 7,
    mediaType: 'movie',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q723830'],
  },
  {
    key: 'best_film_supporting_actress',
    nameZh: '电影最佳女配角',
    nameEn: 'Best Supporting Actress – Motion Picture',
    group: 'acting_directing',
    order: 8,
    mediaType: 'movie',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q822907'],
  },
  // Film Director, Feature & Craft 16:9 Gallery (9-15)
  {
    key: 'best_director',
    nameZh: '最佳导演',
    nameEn: 'Best Director',
    group: 'feature',
    order: 9,
    mediaType: 'movie',
    isChronicleFilter: true,
    wikidataQids: ['Q586356'],
  },
  {
    key: 'best_screenplay',
    nameZh: '最佳剧本',
    nameEn: 'Best Screenplay',
    group: 'craft',
    order: 10,
    mediaType: 'movie',
    wikidataQids: ['Q849124'],
  },
  {
    key: 'best_animated_feature',
    nameZh: '最佳动画长片',
    nameEn: 'Best Animated Feature Film',
    group: 'feature',
    order: 11,
    mediaType: 'movie',
    isChronicleFilter: true,
    wikidataQids: ['Q878902'],
  },
  {
    key: 'best_non_english_film',
    nameZh: '最佳非英语电影',
    nameEn: 'Best Non-English Language Film',
    group: 'feature',
    order: 12,
    mediaType: 'movie',
    isChronicleFilter: true,
    wikidataQids: ['Q387380'],
  },
  {
    key: 'best_original_score',
    nameZh: '最佳原创配乐',
    nameEn: 'Best Original Score',
    group: 'craft',
    order: 13,
    mediaType: 'movie',
    wikidataQids: ['Q1422140'],
  },
  {
    key: 'best_original_song',
    nameZh: '最佳原创歌曲',
    nameEn: 'Best Original Song',
    group: 'craft',
    order: 14,
    mediaType: 'movie',
    wikidataQids: ['Q1472235'],
  },
  {
    key: 'cinematic_box_office',
    nameZh: '电影与票房成就奖',
    nameEn: 'Cinematic and Box Office Achievement',
    group: 'feature',
    order: 15,
    mediaType: 'movie',
    isChronicleFilter: true,
    wikidataQids: ['Q124316689'],
  },
  // TV Top (16-18)
  {
    key: 'best_tv_drama',
    nameZh: '剧情类最佳剧集',
    nameEn: 'Best Television Series – Drama',
    group: 'top',
    order: 16,
    mediaType: 'tv',
    track: 'tv_drama',
    isChronicleFilter: true,
    wikidataQids: ['Q1255198'],
  },
  {
    key: 'best_tv_comedy',
    nameZh: '音乐/喜剧类最佳剧集',
    nameEn: 'Best Television Series – Musical or Comedy',
    group: 'top',
    order: 17,
    mediaType: 'tv',
    track: 'tv_comedy',
    isChronicleFilter: true,
    wikidataQids: ['Q596294'],
  },
  {
    key: 'best_tv_limited',
    nameZh: '最佳限定剧/电视电影',
    nameEn: 'Best Limited Series or TV Movie',
    group: 'top',
    order: 18,
    mediaType: 'tv',
    track: 'tv_limited',
    isChronicleFilter: true,
    wikidataQids: ['Q265435'],
  },
  // TV Acting Portrait Corridor (19-27)
  {
    key: 'best_tv_actor_drama',
    nameZh: '剧情类最佳男主角',
    nameEn: 'Best TV Actor – Drama',
    group: 'acting_directing',
    order: 19,
    mediaType: 'tv',
    track: 'tv_drama',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q1257493'],
  },
  {
    key: 'best_tv_actress_drama',
    nameZh: '剧情类最佳女主角',
    nameEn: 'Best TV Actress – Drama',
    group: 'acting_directing',
    order: 20,
    mediaType: 'tv',
    track: 'tv_drama',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q1257501'],
  },
  {
    key: 'best_tv_actor_comedy',
    nameZh: '音乐/喜剧类最佳男主角',
    nameEn: 'Best TV Actor – Musical or Comedy',
    group: 'acting_directing',
    order: 21,
    mediaType: 'tv',
    track: 'tv_comedy',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q138996'],
  },
  {
    key: 'best_tv_actress_comedy',
    nameZh: '音乐/喜剧类最佳女主角',
    nameEn: 'Best TV Actress – Musical or Comedy',
    group: 'acting_directing',
    order: 22,
    mediaType: 'tv',
    track: 'tv_comedy',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q1255210'],
  },
  {
    key: 'best_tv_actor_limited',
    nameZh: '限定剧最佳男主角',
    nameEn: 'Best TV Actor – Limited Series',
    group: 'acting_directing',
    order: 23,
    mediaType: 'tv',
    track: 'tv_limited',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q251542'],
  },
  {
    key: 'best_tv_actress_limited',
    nameZh: '限定剧最佳女主角',
    nameEn: 'Best TV Actress – Limited Series',
    group: 'acting_directing',
    order: 24,
    mediaType: 'tv',
    track: 'tv_limited',
    isPortraitSlot: true,
    isChronicleFilter: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q673229'],
  },
  {
    key: 'best_tv_supporting_actor',
    nameZh: '剧集最佳男配角',
    nameEn: 'Best Supporting Actor – Television',
    group: 'acting_directing',
    order: 25,
    mediaType: 'tv',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q911797'],
  },
  {
    key: 'best_tv_supporting_actress',
    nameZh: '剧集最佳女配角',
    nameEn: 'Best Supporting Actress – Television',
    group: 'acting_directing',
    order: 26,
    mediaType: 'tv',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q1259395'],
  },
  {
    key: 'best_tv_standup_comedy',
    nameZh: '电视最佳单口喜剧表演',
    nameEn: 'Best Performance in Stand-Up Comedy on Television',
    group: 'acting_directing',
    order: 27,
    mediaType: 'tv',
    isPortraitSlot: true,
    allowMultiplePerTitle: true,
    wikidataQids: ['Q131445515'],
  },
];

export const GOLDEN_GLOBE_CATEGORY_MAP = new Map(GOLDEN_GLOBE_CATEGORIES.map((c) => [c.key, c]));
export const GOLDEN_GLOBE_WIKIDATA_QID_MAP = new Map<string, AwardCategoryDef>();
for (const cat of GOLDEN_GLOBE_CATEGORIES) {
  for (const qid of cat.wikidataQids) {
    GOLDEN_GLOBE_WIKIDATA_QID_MAP.set(qid, cat);
  }
}

export const AWARD_BODY_META: Record<AwardBody, AwardBodyMeta> = {
  oscars: {
    key: 'oscars',
    nameZh: '奥斯卡',
    fullNameZh: '奥斯卡金像奖',
    nameEn: 'Oscars',
    fullNameEn: 'Academy Awards',
    archiveTitleZh: '奥斯卡金像奖 · 年度典藏',
    archiveTitleEn: 'ACADEMY AWARDS · ARCHIVE',
    defaultMediaType: 'movie',
    topCategoryKeys: ['best_picture'],
    estimateCeremonyNumber: (year) => year - 1928,
    categories: OSCAR_CATEGORIES,
  },
  emmys: {
    key: 'emmys',
    nameZh: '艾美奖',
    fullNameZh: '黄金时段艾美奖',
    nameEn: 'Emmys',
    fullNameEn: 'Primetime Emmy Awards',
    archiveTitleZh: '艾美奖 · 年度典藏',
    archiveTitleEn: 'PRIMETIME EMMYS · ARCHIVE',
    defaultMediaType: 'tv',
    topCategoryKeys: ['best_drama_series', 'best_comedy_series', 'best_limited_series'],
    estimateCeremonyNumber: (year) => year - 1948,
    categories: EMMY_CATEGORIES,
  },
  golden_globes: {
    key: 'golden_globes',
    nameZh: '金球奖',
    fullNameZh: '金球奖',
    nameEn: 'Golden Globes',
    fullNameEn: 'Golden Globe Awards',
    archiveTitleZh: '金球奖 · 年度典藏',
    archiveTitleEn: 'GOLDEN GLOBE AWARDS · ARCHIVE',
    defaultMediaType: null,
    topCategoryKeys: [
      'best_motion_picture_drama',
      'best_motion_picture_musical_comedy',
      'best_tv_drama',
      'best_tv_comedy',
      'best_tv_limited',
    ],
    estimateCeremonyNumber: (year) => year - 1943,
    categories: GOLDEN_GLOBE_CATEGORIES,
  },
};

const AWARD_CATEGORY_MAPS: Record<AwardBody, Map<string, AwardCategoryDef>> = {
  oscars: OSCAR_CATEGORY_MAP,
  emmys: EMMY_CATEGORY_MAP,
  golden_globes: GOLDEN_GLOBE_CATEGORY_MAP,
};

export function parseAwardBody(raw: string | null | undefined): AwardBody {
  const normalized = String(raw ?? '').trim().toLowerCase();
  if (normalized === 'emmys') return 'emmys';
  if (normalized === 'golden_globes' || normalized === 'golden-globes') return 'golden_globes';
  return 'oscars';
}

export function getAwardBodyMeta(body: AwardBody): AwardBodyMeta {
  return AWARD_BODY_META[body] ?? AWARD_BODY_META.oscars;
}

export function getAwardCategoryMap(body: AwardBody): Map<string, AwardCategoryDef> {
  return AWARD_CATEGORY_MAPS[body] ?? OSCAR_CATEGORY_MAP;
}

export function getAwardCategoryDef(
  body: AwardBody,
  categoryKey: string
): AwardCategoryDef | undefined {
  return getAwardCategoryMap(body).get(categoryKey);
}

export function getAwardChronicleCategories(body: AwardBody): AwardCategoryDef[] {
  return getAwardBodyMeta(body).categories.filter((c) => c.isChronicleFilter);
}

export function isTopAwardCategory(body: AwardBody, categoryKey: string): boolean {
  return getAwardBodyMeta(body).topCategoryKeys.includes(categoryKey);
}

export function getDefaultMediaTypeForAward(body: AwardBody): 'movie' | 'tv' | null {
  return getAwardBodyMeta(body).defaultMediaType;
}

export const AWARD_CURATED_TAGS: {
  key: AwardCuratedTagKey;
  labelZh: string;
  labelEn: string;
}[] = [
  { key: 'sweep', labelZh: '横扫 ≥5 奖', labelEn: 'Sweep (5+)' },
  { key: 'biggest_snub', labelZh: '最大陪跑', labelEn: 'Biggest Snub' },
  { key: 'indie_miracle', labelZh: '独立佳作', labelEn: 'Indie Breakout' },
  { key: 'non_english', labelZh: '非英语佳作', labelEn: 'Non-English' },
];

export function formatCeremonyOrdinal(num: number): string {
  const mod100 = num % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${num}th`;
  switch (num % 10) {
    case 1: return `${num}st`;
    case 2: return `${num}nd`;
    case 3: return `${num}rd`;
    default: return `${num}th`;
  }
}
