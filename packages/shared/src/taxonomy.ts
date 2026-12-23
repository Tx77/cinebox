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
