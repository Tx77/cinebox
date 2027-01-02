import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { withTransaction, type CineboxDb } from '../db/index.js';
import { refreshMediaFts } from '../db/migrations.js';
import { extractVisualMeta } from './media-cache.js';

interface DemoItemDef {
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  imdbId: string;
  titleZh: string;
  titleOriginal: string;
  originalLanguage: string;
  year: number;
  releaseDate: string;
  runtime: number;
  certification: string;
  originCountry: string;
  episodeStatus?: string;
  genres: string[];
  providers: string[];
  taglineZh: string;
  taglineOriginal: string;
  overviewZh: string;
  overviewOriginal: string;
  vibeTags: string[];
  ratingTmdb: number;
  ratingImdb?: number;
  ratingRt?: number;
  ratingMc?: number;
  ratingDouban?: number;
  voteCount: number;
  popularity: number;
  hero?: boolean;
  sourceTag: 'trending' | 'archaeology' | 'demo';
  palette: [string, string, string];
  motif: 'horizon' | 'monolith' | 'orbital' | 'neon' | 'lighthouse' | 'fjord' | 'desert' | 'archive';
  trailerKey: string;
  trailerTitle: string;
  userState?: {
    status: 'watching' | 'watchlist' | 'watched' | 'skipped';
    personalRating?: number;
    note?: string;
  };
  seasons?: { seasonNumber: number; name: string; episodeCount: number; airDate: string }[];
  directorIdx: number;
  castIdxs: number[];
  similarTmdbIds: number[];
}

const DEMO_PEOPLE = [
  { tmdbPersonId: 900101, nameZh: '丹尼斯·维伦纽瓦', nameOriginal: 'Denis Villeneuve', role: 'director', palette: ['#283848', '#11161d'], bio: '加拿大导演，以冷峻宏大的科幻叙事、克制的声画语言与极强空间质感著称。', birthday: '1967-10-03', place: 'Canada' },
  { tmdbPersonId: 900102, nameZh: '林昀熙', nameOriginal: 'Yunxi Lin', role: 'cast', palette: ['#3a2d3d', '#151018'], bio: '活跃于科幻与悬疑剧集的实力派演员，擅长演绎克制而富有张力的角色。', birthday: '1991-04-12', place: 'Taiwan' },
  { tmdbPersonId: 900103, nameZh: '周海生', nameOriginal: 'Haisheng Zhou', role: 'director', palette: ['#233a3d', '#0f181a'], bio: '擅长雨夜海港与密闭空间悬疑题材的新生代导演。', birthday: '1984-09-21', place: 'Shanghai' },
  { tmdbPersonId: 900104, nameZh: '艾琳·索伦森', nameOriginal: 'Elin Sorensen', role: 'cast', palette: ['#3d3328', '#171310'], bio: '挪威演员，多次出演北欧犯罪与冰原悬疑作品。', birthday: '1989-11-08', place: 'Norway' },
  { tmdbPersonId: 900105, nameZh: '许安宁', nameOriginal: 'Anning Xu', role: 'cast', palette: ['#2c334a', '#10131e'], bio: '因多部高分独立剧情与科幻长剧获得广泛关注。', birthday: '1994-06-15', place: 'Hong Kong' },
  { tmdbPersonId: 900106, nameZh: '罗杰·迪金斯', nameOriginal: 'Roger Deakins', role: 'cinematography', palette: ['#3a3228', '#15120f'], bio: '传奇摄影指导，擅长以自然光源与雾气雕塑影院级纵深画面。', birthday: '1949-05-24', place: 'UK' },
];

const DEMO_ITEMS: DemoItemDef[] = [
  {
    tmdbId: 910001, mediaType: 'movie', imdbId: 'tt9100001',
    titleZh: '夜航星海', titleOriginal: 'Nightward Tide', originalLanguage: 'zh',
    year: 2026, releaseDate: '2026-10-16', runtime: 138, certification: 'PG-13', originCountry: 'CN',
    genres: ['scifi', 'mystery'], providers: ['apple_tv_plus'],
    taglineZh: '失联十二年的探测船，在暴雨深夜悄然靠岸。',
    taglineOriginal: 'Twelve years silent. Tonight, the harbor lights come back on.',
    overviewZh: '失联已久的深空探测船在暴雨深夜悄然驶回港湾，船舱空无一人，黑匣子却持续播报着一段尚未发生的未来航行日志。港口声呐工程师与事故调查官被迫在迷雾与潮汐之间拼凑真相。',
    overviewOriginal: 'A long-lost deep space vessel drifts back into a storm-lashed harbor with an empty crew deck and a black box broadcasting tomorrow’s logs.',
    vibeTags: ['冷峻悬疑', '雨夜美学', '慢热烧脑'],
    ratingTmdb: 8.4, ratingImdb: 8.5, ratingRt: 92, ratingMc: 84, ratingDouban: 8.7,
    voteCount: 4280, popularity: 98.5, hero: true, sourceTag: 'trending',
    palette: ['#0f2e3f', '#1c4452', '#0a1218'], motif: 'horizon',
    trailerKey: 'YoHD9XEInc0', trailerTitle: '官方正式预告',
    userState: { status: 'watchlist' },
    directorIdx: 2, castIdxs: [1, 4, 5], similarTmdbIds: [910002, 910003, 910005],
  },
  {
    tmdbId: 910002, mediaType: 'movie', imdbId: 'tt9100002',
    titleZh: '轨道沉默', titleOriginal: 'Orbit Silence', originalLanguage: 'en',
    year: 2026, releaseDate: '2026-08-22', runtime: 129, certification: 'PG-13', originCountry: 'US',
    genres: ['scifi', 'thriller'], providers: ['max'],
    taglineZh: '距地面四百公里，没有谁能听见舱门松动的声音。',
    taglineOriginal: 'Four hundred kilometers up, silence is the loudest warning.',
    overviewZh: '两座退役空间站即将并轨拆解，值守工程师在最后 36 小时里发现导航时钟出现毫秒级偏移。所有地面联络窗口陆续关闭，她必须在下一次黑障前决定是否切断主锚。',
    overviewOriginal: 'During the final 36 hours of decommissioning two aging orbital stations, an engineer uncovers a drift in the navigation clock.',
    vibeTags: ['幽闭紧张', '硬核科幻', '极简配乐'],
    ratingTmdb: 8.1, ratingImdb: 8.2, ratingRt: 89, ratingMc: 80,
    voteCount: 3150, popularity: 91.2, hero: true, sourceTag: 'trending',
    palette: ['#132033', '#2d4661', '#090d14'], motif: 'orbital',
    trailerKey: 'zSWdZVtXT7E', trailerTitle: '官方正式预告',
    userState: { status: 'watched', personalRating: 9, note: '声音设计极克制，影院级窒息感。' },
    directorIdx: 0, castIdxs: [3, 1, 5], similarTmdbIds: [910001, 910004, 910006],
  },
  {
    tmdbId: 910003, mediaType: 'tv', imdbId: 'tt9100003',
    titleZh: '雾海灯塔', titleOriginal: 'The Beacon', originalLanguage: 'no',
    year: 2026, releaseDate: '2026-09-05', runtime: 54, certification: 'TV-MA', originCountry: 'NO',
    episodeStatus: '更新至 S02E06',
    genres: ['mystery', 'crime', 'drama'], providers: ['netflix'],
    taglineZh: '潮水退去之后，礁石下多出了一台仍在运转的电台。',
    taglineOriginal: 'When the fog lifts, the island answers back.',
    overviewZh: '北大西洋一座仅剩十七名居民的灯塔岛连续两周断航。来自奥斯陆的调查员登岛核查旧案，却发现岛上每户人家保存着截然不同的那晚时间线。',
    overviewOriginal: 'Cut off by winter storms, a remote North Atlantic lighthouse island guards seventeen conflicting accounts of a single night.',
    vibeTags: ['北欧凛冽', '群像悬疑', '适合周末连刷'],
    ratingTmdb: 8.3, ratingImdb: 8.4, ratingRt: 94, ratingMc: 82,
    voteCount: 2890, popularity: 94.0, hero: true, sourceTag: 'trending',
    palette: ['#162630', '#314c59', '#0b1115'], motif: 'lighthouse',
    trailerKey: '6ZfuNTqbHE8', trailerTitle: '第二季先导预告',
    userState: { status: 'watching' },
    seasons: [
      { seasonNumber: 1, name: '第一季', episodeCount: 8, airDate: '2024-10-12' },
      { seasonNumber: 2, name: '第二季', episodeCount: 8, airDate: '2026-09-05' },
    ],
    directorIdx: 2, castIdxs: [3, 4], similarTmdbIds: [910001, 910007, 910008],
  },
  {
    tmdbId: 910004, mediaType: 'movie', imdbId: 'tt9100004',
    titleZh: '荒原巨构', titleOriginal: 'Monolith', originalLanguage: 'en',
    year: 2025, releaseDate: '2025-11-14', runtime: 146, certification: 'PG-13', originCountry: 'CA',
    genres: ['scifi', 'drama'], providers: ['apple_tv_plus'],
    taglineZh: '风沙抹平了一切边界，唯独留下那座无人建造的方碑。',
    taglineOriginal: 'Built by no one. Waiting for everyone.',
    overviewZh: '地质测绘队在高原腹地发现一座与周边岩层年代完全不符的黑色巨构。随着电磁勘探深入，团队成员开始接收到彼此童年中未曾说出口的记忆碎片。',
    overviewOriginal: 'A survey team deep in the desert encounters a black architectural anomaly whose resonance echoes forgotten memories.',
    vibeTags: ['视听奇观', '哲学留白', '大银幕质感'],
    ratingTmdb: 8.6, ratingImdb: 8.5, ratingRt: 95, ratingMc: 89, ratingDouban: 8.8,
    voteCount: 6420, popularity: 89.4, hero: true, sourceTag: 'trending',
    palette: ['#4a3420', '#7a5735', '#15100c'], motif: 'monolith',
    trailerKey: 'd9MyW72ELq0', trailerTitle: '官方正式预告',
    directorIdx: 0, castIdxs: [1, 3, 5], similarTmdbIds: [910002, 910011, 910014],
  },
  {
    tmdbId: 910005, mediaType: 'movie', imdbId: 'tt9100005',
    titleZh: '流浪边缘', titleOriginal: 'Neon Drift', originalLanguage: 'ja',
    year: 2026, releaseDate: '2026-04-03', runtime: 118, certification: 'R', originCountry: 'JP',
    genres: ['action', 'crime', 'scifi'], providers: ['netflix'],
    taglineZh: '凌晨三点的旧港区，每一盏霓虹都在售卖另一种身份。',
    taglineOriginal: 'At 3 AM, every neon sign sells a different past.',
    overviewZh: '在潮湿拥挤的赛博港城，一名替失物招领处追回记忆芯片的夜班骑手，意外捡到一枚记录着自己三个月后死亡时间的加密磁带。',
    overviewOriginal: 'A night courier recovering lost data drives in a rain-soaked neon district intercepts a tape bearing his own final hour.',
    vibeTags: ['赛博霓虹', '节奏凌厉', '雨夜追逐'],
    ratingTmdb: 7.9, ratingImdb: 8.0, ratingRt: 86,
    voteCount: 1940, popularity: 86.7, sourceTag: 'trending',
    palette: ['#2c1638', '#4f2857', '#0e0a16'], motif: 'neon',
    trailerKey: 'gCcx85zbxz4', trailerTitle: '官方正式预告',
    userState: { status: 'watchlist' },
    directorIdx: 2, castIdxs: [1, 4], similarTmdbIds: [910001, 910012],
  },
  {
    tmdbId: 910006, mediaType: 'tv', imdbId: 'tt9100006',
    titleZh: '极地前哨', titleOriginal: 'Arctic Station', originalLanguage: 'en',
    year: 2025, releaseDate: '2025-12-01', runtime: 58, certification: 'TV-MA', originCountry: 'IS',
    episodeStatus: '已完结 · S01E08',
    genres: ['scifi', 'mystery', 'thriller'], providers: ['apple_tv_plus'],
    taglineZh: '极夜开始的第 41 天，冰层下传来敲击声。',
    taglineOriginal: 'Forty-one days into polar night, the ice knocks back.',
    overviewZh: '科考站越冬班组在钻取万年冰芯时触发了未知低频信号，随后站内温控与卫星链路相继离线。八小时极光窗口里，他们必须辨清究竟是谁先打开了隔离门。',
    overviewOriginal: 'During polar night, a drilling crew unearths a rhythmic signal beneath the glacier as station systems quietly fail.',
    vibeTags: ['极地冷峻', '封闭空间', '高能悬念'],
    ratingTmdb: 8.2, ratingImdb: 8.3, ratingRt: 91, ratingMc: 83,
    voteCount: 2560, popularity: 83.2, sourceTag: 'trending',
    palette: ['#0f2d2e', '#265c52', '#091114'], motif: 'fjord',
    trailerKey: '8g18jFHCLXk', trailerTitle: '第一季正式预告',
    userState: { status: 'watching' },
    seasons: [{ seasonNumber: 1, name: '第一季', episodeCount: 8, airDate: '2025-12-01' }],
    directorIdx: 0, castIdxs: [3, 4], similarTmdbIds: [910002, 910003],
  },
  {
    tmdbId: 910007, mediaType: 'tv', imdbId: 'tt9100007',
    titleZh: '昨日之境', titleOriginal: 'Yesterday Harbor', originalLanguage: 'en',
    year: 2025, releaseDate: '2025-07-18', runtime: 52, certification: 'TV-14', originCountry: 'GB',
    episodeStatus: '更新至 S01E07',
    genres: ['mystery', 'drama'], providers: ['prime_video'],
    taglineZh: '雨夜旧屋的跨时代谜案，电话那头是 1998 年的自己。',
    taglineOriginal: 'A rotary phone connects two rainy nights thirty years apart.',
    overviewZh: '伦敦泰晤士河畔一间即将拆迁的老唱片行里，修复师在整理遗物时接到一通杂音重重的来电，对方报出的案发时间竟早于她出生的年份。',
    overviewOriginal: 'Inside a condemned riverside record shop, a restorer answers a static-filled call from a detective thirty years in the past.',
    vibeTags: ['怀旧温润', '跨时空推理', '余韵悠长'],
    ratingTmdb: 8.0, ratingImdb: 8.1, ratingRt: 88,
    voteCount: 1680, popularity: 81.5, sourceTag: 'trending',
    palette: ['#2e283b', '#4d3f5e', '#100d16'], motif: 'archive',
    trailerKey: 'n9xhJrPXop4', trailerTitle: '官方正式预告',
    seasons: [{ seasonNumber: 1, name: '第一季', episodeCount: 8, airDate: '2025-07-18' }],
    directorIdx: 2, castIdxs: [4, 5], similarTmdbIds: [910001, 910003],
  },
  {
    tmdbId: 910008, mediaType: 'movie', imdbId: 'tt9100008',
    titleZh: '深海回声', titleOriginal: 'Deep Echo', originalLanguage: 'en',
    year: 2024, releaseDate: '2024-09-12', runtime: 132, certification: 'R', originCountry: 'US',
    genres: ['crime', 'thriller', 'mystery'], providers: ['max'],
    taglineZh: '海图上被抹去的坐标，藏着一桩沉寂二十年的失踪案。',
    taglineOriginal: 'Some coordinates are erased for a reason.',
    overviewZh: '退役声呐操作员受邀辨识一段私人打捞船传回的海底杂音，却在波形频谱中认出了自己兄长失踪前最后一次船只鸣笛的频率。',
    overviewOriginal: 'A retired sonar analyst hears a familiar foghorn buried inside a deep-sea salvage recording.',
    vibeTags: ['压迫感强', '冷静克制', '声效惊艳'],
    ratingTmdb: 7.8, ratingImdb: 7.9, ratingRt: 85, ratingMc: 76,
    voteCount: 2210, popularity: 76.3, sourceTag: 'trending',
    palette: ['#0f2538', '#1e4259', '#080e14'], motif: 'horizon',
    trailerKey: 'tFMo3UJ4B4g', trailerTitle: '官方正式预告',
    directorIdx: 2, castIdxs: [3, 1], similarTmdbIds: [910003, 910001],
  },
  {
    tmdbId: 910009, mediaType: 'movie', imdbId: 'tt9100009',
    titleZh: '风暴餐馆', titleOriginal: 'Storm Diner', originalLanguage: 'en',
    year: 2024, releaseDate: '2024-05-03', runtime: 104, certification: 'PG-13', originCountry: 'US',
    genres: ['drama', 'comedy'], providers: ['hulu'],
    taglineZh: '台风过境的十二小时，五个陌生人点亮了同一家通宵小店。',
    taglineOriginal: 'One night. Five strangers. Endless coffee.',
    overviewZh: '沿海公路一间濒临转让的 24 小时小餐馆在暴雨封路之夜迎来了最后五位客人。滚烫的咖啡与不期而遇的对话，让每个滞留的夜晚都有了新的出口。',
    overviewOriginal: 'Stranded along a coastal highway during a hurricane, five strangers trade secrets inside a glowing late-night diner.',
    vibeTags: ['深夜治愈', '温暖幽默', '适合独自看'],
    ratingTmdb: 7.7, ratingImdb: 7.6, ratingRt: 90, ratingDouban: 8.1,
    voteCount: 1540, popularity: 72.1, sourceTag: 'trending',
    palette: ['#3d291c', '#734b2f', '#140f0c'], motif: 'neon',
    trailerKey: 'Way9Dexny3w', trailerTitle: '官方正式预告',
    userState: { status: 'watched', personalRating: 8, note: '像冬天深夜喝到一碗热汤。' },
    directorIdx: 2, castIdxs: [4, 1], similarTmdbIds: [910010],
  },
  {
    tmdbId: 910010, mediaType: 'movie', imdbId: 'tt9100010',
    titleZh: '最终落日', titleOriginal: 'Last Sunset', originalLanguage: 'ja',
    year: 2023, releaseDate: '2023-11-22', runtime: 112, certification: 'PG', originCountry: 'JP',
    genres: ['animation', 'drama', 'fantasy'], providers: ['netflix'],
    taglineZh: '夏末最后一班海边电车，只载还没道别的人。',
    taglineOriginal: 'The last coastal train runs only for unspoken goodbyes.',
    overviewZh: '高中毕业生在整理祖父遗留的胶片相机时，意外拍下了一列早已停运的金色电车。沿途每一站都停留在某个人最想重返的傍晚。',
    overviewOriginal: 'An antique film camera reveals a vanished coastal train that stops at the dusk people wish to revisit.',
    vibeTags: ['温柔治愈', '胶片光影', '动画佳作'],
    ratingTmdb: 8.5, ratingImdb: 8.4, ratingRt: 96, ratingMc: 86, ratingDouban: 8.9,
    voteCount: 5120, popularity: 82.8, sourceTag: 'archaeology',
    palette: ['#4a2626', '#8a4c32', '#170f12'], motif: 'desert',
    trailerKey: 'xU47nhruN-Q', trailerTitle: '剧场版预告',
    userState: { status: 'watchlist' },
    directorIdx: 0, castIdxs: [1, 4], similarTmdbIds: [910009],
  },
  {
    tmdbId: 910011, mediaType: 'movie', imdbId: 'tt9100011',
    titleZh: '苔原巨石', titleOriginal: 'Tundra Stone', originalLanguage: 'en',
    year: 2021, releaseDate: '2021-10-08', runtime: 124, certification: 'PG', originCountry: 'GB',
    genres: ['documentary'], providers: ['apple_tv_plus'],
    taglineZh: '用五年光阴，记录风如何雕琢北纬七十度的沉默。',
    taglineOriginal: 'Five winters carved into ancient stone.',
    overviewZh: '摄制组跨越五个极地冬季，以大画幅胶片与原声环境采集，凝视北欧苔原的冻土、驯鹿迁徙与正在消融的古代冰川。',
    overviewOriginal: 'Filmed across five Arctic winters, a meditative portrait of wind, migration, and melting stone.',
    vibeTags: ['空灵震撼', '极致摄影', '助眠减压'],
    ratingTmdb: 8.4, ratingImdb: 8.3, ratingRt: 97,
    voteCount: 980, popularity: 64.0, sourceTag: 'archaeology',
    palette: ['#243330', '#485d52', '#0d1311'], motif: 'fjord',
    trailerKey: 'aAkMkVFwAoo', trailerTitle: '纪录片预告',
    directorIdx: 5, castIdxs: [3], similarTmdbIds: [910004],
  },
  {
    tmdbId: 910012, mediaType: 'movie', imdbId: 'tt9100012',
    titleZh: '夜行都市', titleOriginal: 'Nightbound City', originalLanguage: 'en',
    year: 2019, releaseDate: '2019-06-14', runtime: 131, certification: 'R', originCountry: 'US',
    genres: ['crime', 'action', 'drama'], providers: ['prime_video'],
    taglineZh: '从午夜到破晓，整座城市只剩下两个不想认输的身影。',
    taglineOriginal: 'One night across the concrete maze.',
    overviewZh: '一名即将退休的夜班出租车司机意外卷入城市银行劫案后的撤离路线。没有英雄光环，只有凌晨高架桥上的每一次急转与权衡。',
    overviewOriginal: 'A veteran cabbie is pulled into a silent heist escape across empty midnight highways.',
    vibeTags: ['黑色电影', '节奏紧绷', '冷冽写实'],
    ratingTmdb: 8.0, ratingImdb: 8.1, ratingRt: 88, ratingMc: 78,
    voteCount: 3890, popularity: 74.5, sourceTag: 'archaeology',
    palette: ['#1d2233', '#384159', '#0b0c12'], motif: 'neon',
    trailerKey: 'PLl99DlL6b4', trailerTitle: '官方回顾预告',
    directorIdx: 0, castIdxs: [5, 3], similarTmdbIds: [910005, 910008],
  },
  {
    tmdbId: 910013, mediaType: 'movie', imdbId: 'tt9100013',
    titleZh: '雾山观测', titleOriginal: 'Mist Peak', originalLanguage: 'zh',
    year: 2017, releaseDate: '2017-03-24', runtime: 115, certification: 'PG-13', originCountry: 'TW',
    genres: ['drama', 'mystery'], providers: ['netflix'],
    taglineZh: '云海之上那座老气象站，停摆在最潮湿的夏天。',
    taglineOriginal: 'Above the sea of clouds, memory keeps raining.',
    overviewZh: '两名年轻研究员接手海拔三千米的废弃气象站翻修工作，在泛黄的观测手记里读到一段被刻意抹去的气象异常与往日情谊。',
    overviewOriginal: 'Two young researchers refurbish a misty mountain weather station and uncover a decade-old secret inside its logbooks.',
    vibeTags: ['山雾诗意', '安静克制', '慢热耐看'],
    ratingTmdb: 7.9, ratingImdb: 7.8, ratingDouban: 8.4,
    voteCount: 1420, popularity: 62.4, sourceTag: 'archaeology',
    palette: ['#222c30', '#415254', '#0e1315'], motif: 'fjord',
    trailerKey: '1VIZ89FEjYI', trailerTitle: '官方预告',
    directorIdx: 2, castIdxs: [1, 4], similarTmdbIds: [910011],
  },
  {
    tmdbId: 910014, mediaType: 'movie', imdbId: 'tt9100014',
    titleZh: '潮汐风暴', titleOriginal: 'Tidal Gale', originalLanguage: 'en',
    year: 2014, releaseDate: '2014-11-07', runtime: 152, certification: 'PG-13', originCountry: 'US',
    genres: ['scifi', 'action', 'drama'], providers: ['max'],
    taglineZh: '当海岸线每年后退十米，人类向深渊寻找答案。',
    taglineOriginal: 'When the shore disappears, look beneath the tide.',
    overviewZh: '一支跨国海洋物理团队在太平洋深沟建造了首座潮汐共振实验舱，却在首次满潮测试中目睹了超出物理常识的时空折影。',
    overviewOriginal: 'A marine physics crew builds a resonant chamber in the Pacific trench and triggers an impossible tidal echo.',
    vibeTags: ['宏大史诗', '泪点克制', '必刷经典'],
    ratingTmdb: 8.7, ratingImdb: 8.6, ratingRt: 91, ratingMc: 81, ratingDouban: 9.1,
    voteCount: 9820, popularity: 88.9, sourceTag: 'archaeology',
    palette: ['#13293d', '#24526e', '#081018'], motif: 'horizon',
    trailerKey: 'zSWdZVtXT7E', trailerTitle: '重映官方预告',
    userState: { status: 'watched', personalRating: 10, note: '每年冬天都会重刷一遍。' },
    directorIdx: 0, castIdxs: [3, 5], similarTmdbIds: [910001, 910004],
  },
  {
    tmdbId: 910015, mediaType: 'movie', imdbId: 'tt9100015',
    titleZh: '灰烬之城', titleOriginal: 'Ashen City', originalLanguage: 'en',
    year: 2006, releaseDate: '2006-09-29', runtime: 136, certification: 'R', originCountry: 'GB',
    genres: ['crime', 'drama', 'thriller'], providers: ['prime_video'],
    taglineZh: '在被工业烟雾覆盖的港城，一份旧档案撬动了整个议会。',
    taglineOriginal: 'Every ledger leaves a shadow.',
    overviewZh: '一名基层会计师在核对市政港区改建账目时发现巨额资金流向了二十年前就已注销的造船厂。',
    overviewOriginal: 'A municipal auditor uncovers millions flowing into a shipyard erased from city maps decades ago.',
    vibeTags: ['冷硬写实', '英伦犯罪', '经典重温'],
    ratingTmdb: 8.1, ratingImdb: 8.2, ratingRt: 93, ratingMc: 84, ratingDouban: 8.5,
    voteCount: 5300, popularity: 69.2, sourceTag: 'archaeology',
    palette: ['#2e2824', '#544a42', '#100e0d'], motif: 'archive',
    trailerKey: 'PLl99DlL6b4', trailerTitle: '经典版预告',
    directorIdx: 5, castIdxs: [3, 4], similarTmdbIds: [910012],
  },
  {
    tmdbId: 910016, mediaType: 'movie', imdbId: 'tt9100016',
    titleZh: '第九号放映室', titleOriginal: 'Screening Room Nine', originalLanguage: 'fr',
    year: 1995, releaseDate: '1995-05-19', runtime: 108, certification: 'PG', originCountry: 'FR',
    genres: ['drama', 'romance'], providers: ['apple_tv_plus'],
    taglineZh: '在即将结业的地下影院，每晚九点只放一盘没有片名的胶片。',
    taglineOriginal: 'At nine each night, an untitled reel begins.',
    overviewZh: '巴黎左岸一家老影院闭店前的最后一季，年轻放映员与每晚准时坐在末排的女生借由几盘失传的默片展开了一场无声的书信对话。',
    overviewOriginal: 'During a Parisian cinema’s final season, a projectionist trades quiet notes with a stranger seated in the last row.',
    vibeTags: ['法式浪漫', '影迷情书', '胶片颗粒'],
    ratingTmdb: 8.3, ratingImdb: 8.1, ratingRt: 94, ratingDouban: 8.9,
    voteCount: 4100, popularity: 66.8, sourceTag: 'archaeology',
    palette: ['#3d232b', '#663c46', '#140c10'], motif: 'archive',
    trailerKey: '1VIZ89FEjYI', trailerTitle: '修复版预告',
    directorIdx: 2, castIdxs: [4, 1], similarTmdbIds: [910010],
  },
  {
    tmdbId: 910017, mediaType: 'movie', imdbId: 'tt9100017',
    titleZh: '银翼旧梦', titleOriginal: 'Silver Horizon', originalLanguage: 'en',
    year: 1986, releaseDate: '1986-06-25', runtime: 117, certification: 'R', originCountry: 'US',
    genres: ['scifi', 'mystery'], providers: ['max'],
    taglineZh: '雨声落满玻璃幕墙时，谁还能分清回忆与程序。',
    taglineOriginal: 'All those moments stay inside the rain.',
    overviewZh: '在永夜的工业大都市里，调查员受命追查四名越界逃离的仿生宇航员，却在一次次审讯中开始怀疑自己童年的照片。',
    overviewOriginal: 'Inside a rain-drenched industrial metropolis, an investigator tracks four runaway androids while questioning his own earliest memories.',
    vibeTags: ['永恒经典', '赛博始祖', '氛围巅峰'],
    ratingTmdb: 8.5, ratingImdb: 8.4, ratingRt: 92, ratingMc: 87, ratingDouban: 8.8,
    voteCount: 11200, popularity: 79.4, sourceTag: 'archaeology',
    palette: ['#18293b', '#4d3a4f', '#0a0c12'], motif: 'monolith',
    trailerKey: 'eogpIG53Cis', trailerTitle: '4K修复预告',
    directorIdx: 5, castIdxs: [3, 5], similarTmdbIds: [910005, 910004],
  },
  {
    tmdbId: 910018, mediaType: 'tv', imdbId: 'tt9100018',
    titleZh: '远山来信', titleOriginal: 'Letters from Afar', originalLanguage: 'ja',
    year: 2022, releaseDate: '2022-04-10', runtime: 48, certification: 'TV-PG', originCountry: 'JP',
    episodeStatus: '已完结 · S01E10',
    genres: ['drama', 'comedy', 'family'], providers: ['disney_plus'],
    taglineZh: '每封寄往山谷邮局的迟到信件，都藏着一次未竟的和解。',
    taglineOriginal: 'Delayed letters find the hearts still waiting.',
    overviewZh: '退休邮递员接管了偏远山谷的一所老邮局，专门替人投递那些因地址变迁而尘封多年的信件。十个温暖克制的单元故事，记录人与时间的温柔错位。',
    overviewOriginal: 'A retired postman reopens a quiet mountain post office dedicated to delivering forgotten letters across decades.',
    vibeTags: ['温暖治愈', '单元故事', '轻松下饭'],
    ratingTmdb: 8.2, ratingImdb: 8.0, ratingDouban: 8.6,
    voteCount: 1850, popularity: 67.3, sourceTag: 'archaeology',
    palette: ['#28362e', '#526b59', '#0e1411'], motif: 'desert',
    trailerKey: 'Way9Dexny3w', trailerTitle: '官方预告',
    userState: { status: 'skipped', note: '先存着，年底再看' },
    seasons: [{ seasonNumber: 1, name: '第一季', episodeCount: 10, airDate: '2022-04-10' }],
    directorIdx: 2, castIdxs: [1, 4], similarTmdbIds: [910009, 910010],
  },
];

function escapeXml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function buildMotifSvg(motif: DemoItemDef['motif'], w: number, h: number, accent: string): string {
  switch (motif) {
    case 'monolith':
      return `<rect x="${w * 0.56}" y="${h * 0.16}" width="${w * 0.14}" height="${h * 0.68}" fill="#0a0c10" opacity="0.72" />
              <rect x="${w * 0.56}" y="${h * 0.16}" width="${w * 0.015}" height="${h * 0.68}" fill="${accent}" opacity="0.55" />
              <ellipse cx="${w * 0.63}" cy="${h * 0.85}" rx="${w * 0.25}" ry="${h * 0.04}" fill="#000" opacity="0.45" />`;
    case 'orbital':
      return `<circle cx="${w * 0.66}" cy="${h * 0.44}" r="${Math.min(w, h) * 0.27}" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2"/>
              <circle cx="${w * 0.66}" cy="${h * 0.44}" r="${Math.min(w, h) * 0.15}" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.35)" stroke-width="1.5"/>
              <ellipse cx="${w * 0.66}" cy="${h * 0.44}" rx="${Math.min(w, h) * 0.42}" ry="${Math.min(w, h) * 0.1}" transform="rotate(-18 ${w * 0.66} ${h * 0.44})" fill="none" stroke="rgba(255,255,255,0.26)" stroke-width="1.5"/>`;
    case 'lighthouse':
      return `<polygon points="${w * 0.64},${h * 0.24} ${w * 0.68},${h * 0.24} ${w * 0.71},${h * 0.78} ${w * 0.61},${h * 0.78}" fill="#0c1116" opacity="0.8"/>
              <polygon points="${w * 0.66},${h * 0.27} ${w * 0.22},${h * 0.16} ${w * 0.22},${h * 0.42}" fill="rgba(255,244,210,0.14)"/>
              <circle cx="${w * 0.66}" cy="${h * 0.27}" r="8" fill="#fff3c4" opacity="0.9"/>
              <rect x="0" y="${h * 0.76}" width="${w}" height="${h * 0.24}" fill="#070a0e" opacity="0.72"/>`;
    case 'neon':
      return `<g opacity="0.65">
                <rect x="${w * 0.14}" y="${h * 0.12}" width="${w * 0.12}" height="${h * 0.72}" fill="#0c0914"/>
                <rect x="${w * 0.72}" y="${h * 0.08}" width="${w * 0.16}" height="${h * 0.78}" fill="#0c0914"/>
                <rect x="${w * 0.28}" y="${h * 0.28}" width="${w * 0.015}" height="${h * 0.34}" fill="#5eead4" opacity="0.7"/>
                <rect x="${w * 0.69}" y="${h * 0.22}" width="${w * 0.015}" height="${h * 0.38}" fill="#f472b6" opacity="0.65"/>
                <line x1="${w * 0.5}" y1="${h * 0.55}" x2="${w * 0.5}" y2="${h}" stroke="rgba(255,255,255,0.18)" stroke-width="2"/>
              </g>`;
    case 'fjord':
      return `<polygon points="0,${h * 0.72} ${w * 0.24},${h * 0.36} ${w * 0.52},${h * 0.62} ${w * 0.78},${h * 0.28} ${w},${h * 0.58} ${w},${h} 0,${h}" fill="#090e12" opacity="0.76"/>
              <path d="M ${w * 0.1} ${h * 0.24} Q ${w * 0.45} ${h * 0.04} ${w * 0.85} ${h * 0.22}" fill="none" stroke="rgba(130,255,214,0.28)" stroke-width="26" stroke-linecap="round"/>`;
    case 'desert':
      return `<circle cx="${w * 0.68}" cy="${h * 0.38}" r="${Math.min(w, h) * 0.16}" fill="rgba(255,220,175,0.34)"/>
              <path d="M 0 ${h * 0.72} Q ${w * 0.32} ${h * 0.58} ${w * 0.64} ${h * 0.74} T ${w} ${h * 0.66} L ${w} ${h} L 0 ${h} Z" fill="#120c0a" opacity="0.78"/>`;
    case 'archive':
      return `<circle cx="${w * 0.68}" cy="${h * 0.46}" r="${Math.min(w, h) * 0.26}" fill="rgba(255,245,230,0.08)" stroke="rgba(255,255,255,0.18)" stroke-width="2"/>
              <rect x="${w * 0.52}" y="${h * 0.18}" width="${w * 0.32}" height="${h * 0.56}" rx="6" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1.5"/>`;
    default:
      return `<path d="M 0 ${h * 0.68} Q ${w * 0.35} ${h * 0.54} ${w * 0.72} ${h * 0.66} L ${w} ${h * 0.62} L ${w} ${h} L 0 ${h} Z" fill="#080c12" opacity="0.78"/>
              <ellipse cx="${w * 0.62}" cy="${h * 0.34}" rx="${w * 0.28}" ry="${h * 0.12}" fill="rgba(165,225,255,0.16)"/>`;
  }
}

function makeBackdropSvg(item: DemoItemDef): string {
  const [c1, c2, c3] = item.palette;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="52%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="${c3}"/>
      </linearGradient>
      <radialGradient id="glow" cx="68%" cy="34%" r="55%">
        <stop offset="0%" stop-color="rgba(255,255,255,0.22)"/>
        <stop offset="100%" stop-color="rgba(0,0,0,0)"/>
      </radialGradient>
      <linearGradient id="fade" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="55%" stop-color="rgba(0,0,0,0)"/>
        <stop offset="100%" stop-color="rgba(11,12,16,0.72)"/>
      </linearGradient>
    </defs>
    <rect width="1280" height="720" fill="url(#bg)"/>
    <rect width="1280" height="720" fill="url(#glow)"/>
    ${buildMotifSvg(item.motif, 1280, 720, c2)}
    <rect width="1280" height="720" fill="url(#fade)"/>
    <g opacity="0.18">
      <circle cx="220" cy="140" r="2" fill="#fff"/>
      <circle cx="480" cy="90" r="1.5" fill="#fff"/>
      <circle cx="960" cy="120" r="2" fill="#fff"/>
      <circle cx="1120" cy="210" r="1.2" fill="#fff"/>
      <circle cx="760" cy="160" r="1.5" fill="#fff"/>
    </g>
  </svg>`;
}

function makePosterSvg(item: DemoItemDef): string {
  const [c1, c2, c3] = item.palette;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="750" viewBox="0 0 500 750">
    <defs>
      <linearGradient id="pg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="55%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="${c3}"/>
      </linearGradient>
      <radialGradient id="pglow" cx="55%" cy="30%" r="60%">
        <stop offset="0%" stop-color="rgba(255,255,255,0.20)"/>
        <stop offset="100%" stop-color="rgba(0,0,0,0)"/>
      </radialGradient>
      <linearGradient id="pfade" x1="0%" y1="45%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="rgba(0,0,0,0)"/>
        <stop offset="100%" stop-color="rgba(9,10,14,0.92)"/>
      </linearGradient>
    </defs>
    <rect width="500" height="750" fill="url(#pg)"/>
    <rect width="500" height="750" fill="url(#pglow)"/>
    ${buildMotifSvg(item.motif, 500, 750, c2)}
    <rect width="500" height="750" fill="url(#pfade)"/>
    <text x="36" y="628" fill="#ffffff" font-family="system-ui, -apple-system, 'Microsoft YaHei', sans-serif" font-size="42" font-weight="700" letter-spacing="1">${escapeXml(item.titleZh)}</text>
    <text x="38" y="662" fill="rgba(255,255,255,0.68)" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="500" letter-spacing="2.2">${escapeXml(item.titleOriginal.toUpperCase())}</text>
    <text x="38" y="692" fill="rgba(255,255,255,0.48)" font-family="system-ui, -apple-system, sans-serif" font-size="14">${item.year}  ·  ${item.ratingTmdb.toFixed(1)}</text>
  </svg>`;
}

function makeProfileSvg(name: string, palette: [string, string]): string {
  const initial = escapeXml(name.slice(0, 1));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="185" height="278" viewBox="0 0 185 278">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${palette[0]}"/>
        <stop offset="100%" stop-color="${palette[1]}"/>
      </linearGradient>
    </defs>
    <rect width="185" height="278" fill="url(#bg)"/>
    <circle cx="92" cy="96" r="42" fill="rgba(255,255,255,0.16)"/>
    <path d="M 28 278 C 28 206, 56 172, 92 172 C 128 172, 157 206, 157 278 Z" fill="rgba(255,255,255,0.12)"/>
    <text x="92" y="109" text-anchor="middle" fill="#ffffff" font-family="system-ui, 'Microsoft YaHei', sans-serif" font-size="36" font-weight="600" opacity="0.9">${initial}</text>
  </svg>`;
}

export async function seedDemoLibrary(
  db: CineboxDb,
  mediaDir: string,
  userId?: number | null
): Promise<number> {
  const demoDir = path.join(mediaDir, 'demo');
  fs.mkdirSync(demoDir, { recursive: true });

  // Render profile images
  const personVisuals: { rel: string }[] = [];
  for (const p of DEMO_PEOPLE) {
    const rel = `demo/person_${p.tmdbPersonId}.webp`;
    const full = path.join(mediaDir, rel);
    if (!fs.existsSync(full)) {
      const buf = await sharp(Buffer.from(makeProfileSvg(p.nameZh, p.palette as [string, string])))
        .webp({ quality: 82 })
        .toBuffer();
      fs.writeFileSync(full, buf);
    }
    personVisuals.push({ rel });
  }

  // Render backdrop & poster WebPs
  const itemVisuals: {
    backdropRel: string;
    posterRel: string;
    blurhash: string | null;
    dominantColor: string | null;
  }[] = [];

  for (const item of DEMO_ITEMS) {
    const backdropRel = `demo/backdrop_${item.tmdbId}.webp`;
    const posterRel = `demo/poster_${item.tmdbId}.webp`;
    const bdFull = path.join(mediaDir, backdropRel);
    const psFull = path.join(mediaDir, posterRel);

    let bdBuf: Buffer;
    if (fs.existsSync(bdFull)) {
      bdBuf = fs.readFileSync(bdFull);
    } else {
      bdBuf = await sharp(Buffer.from(makeBackdropSvg(item))).webp({ quality: 82 }).toBuffer();
      fs.writeFileSync(bdFull, bdBuf);
    }

    if (!fs.existsSync(psFull)) {
      const psBuf = await sharp(Buffer.from(makePosterSvg(item))).webp({ quality: 82 }).toBuffer();
      fs.writeFileSync(psFull, psBuf);
    }

    const meta = await extractVisualMeta(bdBuf);
    itemVisuals.push({
      backdropRel,
      posterRel,
      blurhash: meta.blurhash,
      dominantColor: meta.dominantColor,
    });
  }

  let inserted = 0;

  withTransaction(db, () => {
    const personIds: number[] = [];
    const upsertPerson = db.prepare(`
      INSERT INTO people (tmdb_person_id, name_zh, name_original, profile_path, biography, birthday, place_of_birth, known_for_role)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(tmdb_person_id) DO UPDATE SET
        name_zh = excluded.name_zh,
        profile_path = excluded.profile_path,
        biography = excluded.biography
    `);
    const getPersonId = db.prepare(`SELECT id FROM people WHERE tmdb_person_id = ?`);

    DEMO_PEOPLE.forEach((p, idx) => {
      upsertPerson.run(
        p.tmdbPersonId,
        p.nameZh,
        p.nameOriginal,
        personVisuals[idx].rel,
        p.bio,
        p.birthday,
        p.place,
        p.role
      );
      const row = getPersonId.get(p.tmdbPersonId) as { id: number };
      personIds.push(row.id);
    });

    const tmdbToLocal = new Map<number, { id: number; mediaType: 'movie' | 'tv' }>();

    const upsertMedia = db.prepare(`
      INSERT INTO media_items (
        tmdb_id, media_type, imdb_id, title_zh, title_original, original_language,
        release_year, release_date, runtime_minutes, certification, origin_country, episode_status,
        tagline_zh, tagline_original, overview_zh, overview_original, overview_zh_refined, vibe_tags_json,
        rating_tmdb, rating_imdb, rating_rt, rating_mc, rating_douban, vote_count,
        backdrop_path, poster_path, blurhash, dominant_color, popularity, is_hero_candidate, source_tag
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?
      )
      ON CONFLICT(tmdb_id, media_type) DO UPDATE SET
        title_zh = excluded.title_zh,
        backdrop_path = excluded.backdrop_path,
        poster_path = excluded.poster_path,
        blurhash = excluded.blurhash,
        dominant_color = excluded.dominant_color,
        source_tag = excluded.source_tag,
        updated_at = datetime('now')
    `);

    const getMediaId = db.prepare(`SELECT id FROM media_items WHERE tmdb_id = ? AND media_type = ?`);
    const insertGenre = db.prepare(`INSERT OR IGNORE INTO media_genres (media_id, genre_key) VALUES (?, ?)`);
    const insertVibeTag = db.prepare(`INSERT OR IGNORE INTO media_vibe_tags (media_id, tag) VALUES (?, ?)`);
    const insertProvider = db.prepare(`INSERT OR IGNORE INTO media_providers (media_id, provider_key, region) VALUES (?, ?, 'US')`);
    const insertCredit = db.prepare(
      `INSERT OR IGNORE INTO media_credits (media_id, person_id, role_type, character_name, display_order) VALUES (?, ?, ?, ?, ?)`
    );
    const insertVideo = db.prepare(
      `INSERT OR IGNORE INTO media_videos (media_id, youtube_key, title, video_type, language, published_at) VALUES (?, ?, ?, ?, 'zh', ?)`
    );
    const upsertSeason = db.prepare(
      `INSERT INTO tv_seasons (media_id, season_number, name, episode_count, air_date, overview)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(media_id, season_number) DO UPDATE SET episode_count = excluded.episode_count`
    );
    const targetUserId =
      userId && Number.isSafeInteger(userId) && userId > 0
        ? userId
        : ((db.prepare(`SELECT id FROM userdata.users ORDER BY id ASC LIMIT 1`).get() as { id: number } | undefined)?.id ?? null);
    const upsertState = db.prepare(
      `INSERT OR IGNORE INTO userdata.user_states (user_id, tmdb_id, media_type, status, personal_rating, note, watched_at)
       VALUES (?, ?, ?, ?, ?, ?, CASE WHEN ? = 'watched' THEN date('now') ELSE NULL END)`
    );

    DEMO_ITEMS.forEach((item, idx) => {
      const vis = itemVisuals[idx];
      upsertMedia.run(
        item.tmdbId,
        item.mediaType,
        item.imdbId,
        item.titleZh,
        item.titleOriginal,
        item.originalLanguage,
        item.year,
        item.releaseDate,
        item.runtime,
        item.certification,
        item.originCountry,
        item.episodeStatus ?? null,
        item.taglineZh,
        item.taglineOriginal,
        item.overviewZh,
        item.overviewOriginal,
        item.overviewZh,
        JSON.stringify(item.vibeTags),
        item.ratingTmdb,
        item.ratingImdb ?? null,
        item.ratingRt ?? null,
        item.ratingMc ?? null,
        item.ratingDouban ?? null,
        item.voteCount,
        vis.backdropRel,
        vis.posterRel,
        vis.blurhash,
        vis.dominantColor,
        item.popularity,
        item.hero ? 1 : 0,
        item.sourceTag
      );

      const id = (getMediaId.get(item.tmdbId, item.mediaType) as { id: number }).id;
      tmdbToLocal.set(item.tmdbId, { id, mediaType: item.mediaType });

      db.prepare(
        `UPDATE media_items SET effective_rating = COALESCE(rating_imdb, rating_tmdb, rating_douban, 0), studios_json = ? WHERE id = ?`
      ).run(JSON.stringify(item.mediaType === 'tv' ? ['Cinebox Originals'] : ['Cinebox Pictures']), id);

      db.prepare(`DELETE FROM media_genres WHERE media_id = ?`).run(id);
      for (const g of item.genres) insertGenre.run(id, g);

      db.prepare(`DELETE FROM media_vibe_tags WHERE media_id = ?`).run(id);
      for (const t of item.vibeTags) insertVibeTag.run(id, t);

      db.prepare(`DELETE FROM media_providers WHERE media_id = ?`).run(id);
      for (const p of item.providers) insertProvider.run(id, p);

      db.prepare(`DELETE FROM media_credits WHERE media_id = ?`).run(id);
      const director = DEMO_PEOPLE[item.directorIdx];
      insertCredit.run(id, personIds[item.directorIdx], director.role === 'cinematography' ? 'cinematography' : 'director', director.role === 'cinematography' ? '摄影指导' : '导演', 0);
      item.castIdxs.forEach((cIdx, order) => {
        const cp = DEMO_PEOPLE[cIdx];
        insertCredit.run(id, personIds[cIdx], cp.role === 'cinematography' ? 'cinematography' : 'cast', cp.role === 'cinematography' ? '摄影指导' : '主演', order + 1);
      });

      insertVideo.run(id, item.trailerKey, item.trailerTitle, 'Trailer', item.releaseDate);
      insertVideo.run(id, 'YoHD9XEInc0', '先导预告', 'Teaser', item.releaseDate);

      if (item.seasons) {
        for (const s of item.seasons) {
          upsertSeason.run(id, s.seasonNumber, s.name, s.episodeCount, s.airDate, `${item.titleZh}${s.name}官方剧集简介占位。`);
        }
      }

      if (item.userState && targetUserId) {
        upsertState.run(
          targetUserId,
          item.tmdbId,
          item.mediaType,
          item.userState.status,
          item.userState.personalRating ?? null,
          item.userState.note ?? null,
          item.userState.status
        );
      }

      refreshMediaFts(db, id);
      inserted++;
    });

    // Relations
    const insertRel = db.prepare(
      `INSERT OR IGNORE INTO media_relations (source_media_id, target_tmdb_id, target_media_type, target_media_id, relation_type, rank)
       VALUES (?, ?, ?, ?, 'recommended', ?)`
    );
    for (const item of DEMO_ITEMS) {
      const src = tmdbToLocal.get(item.tmdbId);
      if (!src) continue;
      item.similarTmdbIds.forEach((simTmdb, rank) => {
        const target = tmdbToLocal.get(simTmdb);
        if (!target) return;
        insertRel.run(src.id, simTmdb, target.mediaType, target.id, rank);
      });
    }

    // Create a starter collection if none exist for the target user
    if (targetUserId) {
      const colCount = (
        db.prepare(`SELECT COUNT(*) AS cnt FROM userdata.collections WHERE user_id = ?`).get(targetUserId) as {
          cnt: number;
        }
      ).cnt;
      if (colCount === 0) {
        const res = db
          .prepare(`INSERT INTO userdata.collections (user_id, name, description) VALUES (?, ?, ?)`)
          .run(targetUserId, '雨夜科幻片单', '适合关灯戴耳机看的冷峻科幻与悬疑精选');
        const colId = Number(res.lastInsertRowid);
        const insertColItem = db.prepare(
          `INSERT OR IGNORE INTO userdata.collection_items (collection_id, tmdb_id, media_type, sort_order) VALUES (?, ?, ?, ?)`
        );
        [910001, 910002, 910004, 910017].forEach((tid, idx) => {
          const target = tmdbToLocal.get(tid);
          if (target) insertColItem.run(colId, tid, target.mediaType, idx);
        });
      }
    }

    db.prepare(`INSERT INTO sync_logs (action, status, message, items_added) VALUES ('seed-demo', 'ok', ?, ?)`).run(
      `已加载 ${inserted} 部演示片库`,
      inserted
    );
  });

  return inserted;
}

export function clearDemoLibrary(db: CineboxDb, mediaDir: string, userId?: number | null): number {
  const deleted = withTransaction(db, () => {
    const rows = db
      .prepare(`SELECT id FROM media_items WHERE tmdb_id BETWEEN 910001 AND 910099`)
      .all() as { id: number }[];
    const delFts = db.prepare(`DELETE FROM media_fts WHERE media_id = ?`);
    for (const r of rows) delFts.run(r.id);

    const res = db.prepare(`DELETE FROM media_items WHERE tmdb_id BETWEEN 910001 AND 910099`).run();
    db.prepare(`DELETE FROM people WHERE tmdb_person_id BETWEEN 900101 AND 900199`).run();
    db.prepare(`DELETE FROM userdata.user_states WHERE tmdb_id BETWEEN 910001 AND 910099`).run();
    db.prepare(`DELETE FROM userdata.collection_items WHERE tmdb_id BETWEEN 910001 AND 910099`).run();
    if (typeof userId === 'number' && Number.isSafeInteger(userId) && userId > 0) {
      db.prepare(
        `DELETE FROM userdata.collections
         WHERE user_id = ? AND name = '雨夜科幻片单'
           AND NOT EXISTS (SELECT 1 FROM userdata.collection_items ci WHERE ci.collection_id = userdata.collections.id)`
      ).run(userId);
    } else {
      db.prepare(
        `DELETE FROM userdata.collections
         WHERE name = '雨夜科幻片单'
           AND NOT EXISTS (SELECT 1 FROM userdata.collection_items ci WHERE ci.collection_id = userdata.collections.id)`
      ).run();
    }
    db.prepare(`INSERT INTO sync_logs (action, status, message, items_added) VALUES ('clear-demo', 'ok', '已清除演示片库', 0)`).run();
    return Number(res.changes);
  });

  const demoDir = path.join(mediaDir, 'demo');
  if (fs.existsSync(demoDir)) {
    fs.rmSync(demoDir, { recursive: true, force: true });
  }
  return deleted;
}
