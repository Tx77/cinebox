# Cinebox 金球奖（Golden Globe Awards）专题设计与实施规范

> **文档状态**：**已实施并上线（2026-12-29）**——已完成 Stage 1 → Stage 2 → Stage 3 全链路实施与验收（共享层 27 类目与 `GLOBE_TRACKS`、1996–2026 第 53–83 届 4,001 条 100% TMDB ID 对齐静态底库、后端路由与 Wikidata/Wikipedia 追新适配器、垂直双半球主舞台与 12 列全出血展台工作台、跨奖直达胶囊、桌面 1440/1920 + 移动 390 + `READ_ONLY_MODE=true` E2E 走查、三专题 H5 无字剧照满屏首屏与极简底线切换条，以及全量构建测试上线）。  
> **存放路径**：`docs/design-specs/golden-globes/`  
> **定位**：Cinebox「三大奖项典藏（奥斯卡 / 艾美奖 / 金球奖）」第三篇章——**影剧双璧 · 颁奖季风向标**。与奥斯卡（**1** · 单幅全出血大银幕 · 香槟金 `#D4B475`）及艾美奖（**3** · 斜切三联画 · 暖钛银 `#DBD6CB`）共同构成 **`1 → 2 → 3`** 的建筑视觉序列，自身采用 **2 · 垂直双半球对映主舞台 · 玫瑰古铜 `#C4836B`**。

---

## 0. 既有底座清单与 7 条定稿红线

### 0.1 已就绪底座（严禁重复造轮子）
以下底层能力已在仓库中落地并经全量校验通过，新 Session 直接复用：

- **共享层 `@cinebox/shared`（`packages/shared/src/taxonomy.ts`、`types.ts`）**：
  - `AwardBody` 已含 `'golden_globes'`；
  - `AWARD_BODY_META.golden_globes` 已注册（`defaultMediaType: null`、`topCategoryKeys` 已列齐 5 大头奖、`estimateCeremonyNumber: (y) => y - 1943`）；
  - `parseAwardBody` 已同时兼容 `'golden_globes'` 与 `'golden-globes'`。
- **SQLite Schema（`apps/server/src/db/migrations.ts`）**：
  - `award_ceremonies`、`media_awards`、`award_film_notes` 三表 `CHECK` 约束已允许 `'golden_globes'`；
  - `media_awards` 已包含 `track`、`network`、`season_number` 列。
- **后端服务与路由（`apps/server/src/`）**：
  - `services/awards-seed.ts`：`buildAwardDedupeKey`、`resolveAwardSeedPath('golden_globes')`、`importAwardSeed`、`hasAwardBodySeeded` 已支持混合介质隔离（已通过同 TMDB ID 电影/剧集混装集成测试）；
  - `routes/awards.ts`：`filmGroupKey` 已包含 `media_type`；`GET /api/awards/films/:tmdbId` 在 `defaultMediaType: null` 下已支持 `?mediaType=movie|tv` 精准定位；
  - `services/tmdb.ts`：Phase 0 每日自动扩库优先级 `AWARD_EXPAND_PRIORITY = ['oscars', 'golden_globes', 'emmys']`（`getPendingAwardMediaCounts` 与 SQL 排序）**已内置就位，无需改动**；
  - `services/awards-sync.ts`：`isInAwardWindow('golden_globes')` 已预留每年 **1 月 1 日 – 1 月 20 日** 窗口。
- **前端换肤与跨页联动（`apps/web/src/`）**：
  - `index.css` 已落地 `[data-award-theme="golden_globes"]` 玫瑰古铜全套语义变量（`#E5B39B` / `#C4836B` / `#7A4E3E`，观众缘 `#9BA7B8`）；
  - `components/awards/AwardBodyIcon.tsx` 已内联 `GlobeMeridianIcon`（`1.35px` 极细线框经纬球体）；
  - 5 处 Portal 节点主题透传及详情/影人页 `?body=golden_globes` 回跳均已就位。

### 0.2 本期必守的 7 条定稿红线
1. **颁奖日历年口径**：`ceremony_year` 一律按颁奖日历年落库（第 53 届 = `1996`，第 82 届 = `2025`，第 83 届 = `2026`，共 31 届）；界面届次号优先读取库内 `ceremony_number`（兜底 `estimateCeremonyNumber`）。
2. **全链路 `mediaType` 显式透传**：因 `defaultMediaType: null`，所有从金球奖卡片、双半球 Hero、胶片坞、荣誉殿堂、奥斯卡风向标、按奖项纵览、抽屉跨届/跨奖跳转打开档案抽屉时，**必须显式携带 `mediaType=movie|tv`**（URL 参数新增 `&mediaType=movie|tv`），杜绝同 TMDB ID 电影与剧集碰撞。
3. **参考图取舍与无框红线**：沿用 5 张参考图的大体构图与玫瑰古铜质感，但**严禁照搬图中出现的卡片/展台/胶片坞描边 `border`**（统一使用无边框 + 双层深暗投影与玫瑰古铜外溢柔光 + `-translate-y-1` + 非命中项 `opacity-45`）；顶栏与悬浮双胶囊沿用真实 `Layout.tsx` 与 `AwardsPage.tsx`（双胶囊悬浮于全出血 Hero 内，不额外占黑带）；档案抽屉沿用现有无框 `1.5px` 竖光缝结构（不做图中带框条目）；移动端 `vaul` 无单边 `border-t`、Hero `maskImage` 防白缝及 `TrailerModal` Portal `z-[130]` 叠层守卫严格保持现有实现。
4. **全站互斥切换动画统一**：双半球赛道切换、介质三档切换、荣誉殿堂切换等全部同组互斥控件，必须统一使用 `motion/react` 的 `layoutId` + `TAB_SPRING`（每组全局唯一 `layoutId`，文字与图标层 `relative z-10`），严禁硬切。
5. **真实联查跨奖逻辑（零假数据）**：
   - **奥斯卡风向标（Screen 2）**：按 `ceremony_year` **同年份精确匹配** `award_body = 'oscars'` 且 `media_type = 'movie'` 的获奖记录（金球奖 1 月与奥斯卡 3 月评选同一年发行影片）。
   - **抽屉跨奖直达胶囊**：电影查同年 `oscars`（`ceremony_year = year`）；剧集查 `emmys` 时**必须放宽匹配 `ceremony_year IN (year - 1, year)`**（因金球 1 月评选上一年剧集，如《幕府将军》2024 年 9 月获第 76 届艾美奖、2025 年 1 月获第 82 届金球奖），取获奖数最高或最近一届。
6. **标准化出品方 / 首播平台聚合**：电影取主要出品/发行方（如 `A24`、`Searchlight`、`Universal`、`Warner Bros.`、`Netflix`、`Sony Pictures` 等），剧集复用标准化 `network`（`HBO` / `HBO Max` / `FX` / `Netflix` / `Apple TV+` / `Hulu` / `AMC` / `Showtime` / `ABC` / `NBC` / `CBS` / `FOX` / `Prime Video` 等），供 Screen 2 的 5 阶玫瑰古铜比例光条筛选。
7. **按历史真实设立年份收录分类 + 数据与分类准确性硬性条件（与艾美奖口径一致）**：金球奖某一年份官方实际设有并颁发了哪些电影/电视分类，就真实收录哪些分类（不人为删减真实奖项、也不向未设立年份补假空槽）；**数据准确性与分类准确性为不可妥协的硬性条件**。1996–2026（第 53–83 届）须逐年核对官方历史变更：
   - `best_animated_feature`（最佳动画长片）：**2007 年（第 64 届）**起设立，1996–2006 自动不显示；
   - `cinematic_box_office`（电影与票房成就奖 / Cinematic and Box Office Achievement）：**2024 年（第 81 届）**起设立，归属电影特色/工艺区，2024–2026 真实展示；
   - `best_tv_standup_comedy`（电视最佳单口喜剧表演 / Best Performance in Stand-Up Comedy on Television）：**2024 年（第 81 届）**起设立，归属剧集区，2024–2026 真实展示；
   - **2023 年（第 80 届）剧集男女配角临时拆分**：官方曾拆分为「剧情/音乐喜剧剧集配角」与「限定剧配角」（当届有 2 位男配、2 位女配，第 81 届起恢复合并）；`allowMultiplePerTitle: true` 且 `buildAwardDedupeKey` 已按人物区分，必须完整保留当届全部真实获奖者与提名者（并在 `characterOrNote` 或分类说明中体现，绝不覆盖丢弃）；
   - 历史更名品类按语义归一到标准 `category_key`（如 `Best Foreign Language Film` → `best_non_english_film`、`Best Miniseries or Television Film` → `best_tv_limited`）；非影视剧奖项（如若未来新设纯音频播客奖）不强行纳入 TMDB 影视媒体库，但凡属电影/剧集正式奖项必须按年准确收录。

---

## 1. 视觉资产清单（参考图与主题 Token）

### 1.1 参考图取舍表（`docs/design-specs/golden-globes/refs/`）

| 文件路径 | 覆盖视图 | 保留的大体设计（已确认匹配） | 按 Cinebox 现有规范修正（不照搬） |
| --- | --- | --- | --- |
| `refs/01-globes-hero-dual-stage.jpg` | 第一屏 · 双半球主舞台 | `72/28` 垂直双半球对映 Hero（左电影 / 右剧集，极细垂直玫瑰古铜光丝分隔）、左半球底部紧凑赛道切换条（电影 2 轨 / 剧集 3 轨）、下方吸顶年份刻度尺 | 顶栏与悬浮双胶囊复用真实 `Layout.tsx` + `AwardsPage.tsx`（悬浮于全出血 Hero 内）；刻度尺直接复用 `OpticalYearRail.tsx` |
| `refs/02-globes-gala-workbench.jpg` | 第二屏 · 风向标与展台 | 顶部影/剧双赢家药丸、左右 `50/50`「5 阶玫瑰古铜出品/平台光条 + 奥斯卡风向标重合胶囊」、介质三档切换、全宽展台 + 玫瑰古铜 `ApertureDial` + 16:9 胶片坞（含 `电影`/`剧集` 微标） | 去掉展台外框与胶片坞缩略卡描边 `border`（改用无框深暗投影 + 底部 `1.5px` 进度条）；介质切换统一 `layoutId` + `TAB_SPRING` |
| `refs/03-globes-honors-hall.jpg` | 第三屏 · 电影荣誉殿堂 | 电影模式 **`6 列` 3:4 表演肖像廊** + **`2×3` 共 6 格 16:9 导演与工艺剧照卡**、双向聚光灯联动多卡高亮 | 去掉所有卡片 `border`，改用无框 + 双层暗影与玫瑰古铜外溢柔光 + `-translate-y-1` + 非命中项 `opacity-45` |
| `refs/03b-globes-tv-honors.jpg` | 第三屏 · 剧集荣誉变体 | 剧集模式 **`2×4` 共 8 格 3:4 表演肖像廊**（不硬凑剧集工艺区） | 去掉所有卡片 `border`，统一保持 `aspect-[3/4]` + `object-cover object-top` |
| `refs/04-globes-dossier-drawer.jpg` | 第四屏 · 档案抽屉 | 顶部剧照左上角 `同年奥斯卡 3 奖 ↗` 跨奖直达胶囊（剧集对应联动 `同年艾美奖 ↗`），右侧双介质档案排版 | 直接复用现有 `OscarFilmDossierDrawer.tsx`（保持无框 `1.5px` 竖光缝列表、移动端 `vaul` 与 `TrailerModal` 叠层守卫） |

### 1.2 主题色矩阵（`index.css` 已落地）

| 维度 | 奥斯卡 Oscars（已上线） | **金球奖 Golden Globes（本期）** | 艾美奖 Emmys（已上线） |
| --- | --- | --- | --- |
| **主题意象** | 电影节年鉴 × 光学精密 | **午夜晚宴 × 玫瑰古铜子午线** | 黄金档典藏 × 建筑暖钛银 |
| `--award-accent-bright` | `#E8CF9C`（香槟亮金） | **`#E5B39B`（暖玫瑰亮铜）** | `#F4F0E8`（暖钛亮银） |
| `--award-accent-primary` | `#D4B475`（香槟金） | **`#C4836B`（玫瑰古铜）** | `#DBD6CB`（暖钛银） |
| `--award-accent-muted` | `#8E774D` | **`#7A4E3E`** | `#9E9990` |
| `--award-audience-color` | `#9BA7B8`（冷银灰） | **`#9BA7B8`（冷银灰）** | `#9BA7B8`（冷银灰） |
| **极细图腾** | `OscarLaurelIcon` | **`GlobeMeridianIcon`**（已内联 `AwardBodyIcon.tsx`） | `EmmyAtomIcon` |
| **主舞台构图** | **1** · 单幅全出血大银幕 | **2 · 垂直双半球对映** | **3** · 斜切三联画 |

---

## 2. 标准品类字典与赛道注册（`packages/shared/src/taxonomy.ts`）

### 2.1 赛道类型与常量
新增 `GlobeTrackKey` 与 `GLOBE_TRACKS`：

```ts
export type GlobeTrackKey =
  | 'film_drama'
  | 'film_comedy'
  | 'tv_drama'
  | 'tv_comedy'
  | 'tv_limited';

export const GLOBE_TRACKS: {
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
];
```

### 2.2 标准品类表（25 项经典 + 历史新增正式影视分类，按实际设立年份真实收录）
挂载到 `AWARD_BODY_META.golden_globes.categories`、`GOLDEN_GLOBE_CATEGORY_MAP`、`GOLDEN_GLOBE_WIKIDATA_QID_MAP` 及 `AWARD_CATEGORY_MAPS.golden_globes`。

> 注意：`best_director` 在金球奖 Screen 3 电影模式下固定位于**下排导演与特色/工艺 `16:9` 剧照区首位**，其余特色/工艺项紧随其后（`order` 9–15），确保上排纯表演 `3:4` 肖像廊与下排剧照区秩序清晰；所有品类均严格按历史设立年份真实展示（未设立年份自动隐藏，新增或拆分奖项完整保留）。Stage 1 生成底库时必须逐年交叉核对官方金球奖届次记录（1996–2026），确保每届开设分类、获奖者、提名数、TMDB ID、`media_type` 与简体中文片名均核验准确。

| `order` | `key` | 中文名 | 英文名 | `group` | `mediaType` | `track` | 肖像 | 纵览 | 多人同片 | 说明 / Wikidata 方向 |
| :---: | --- | --- | --- | --- | :---: | --- | :---: | :---: | :---: | --- |
| 1 | `best_motion_picture_drama` | 剧情片最佳影片 | Best Motion Picture – Drama | `top` | `movie` | `film_drama` | | ✓ | | 电影主奖 1（`P4947` 电影） |
| 2 | `best_motion_picture_musical_comedy` | 音乐/喜剧类最佳影片 | Best Motion Picture – Musical or Comedy | `top` | `movie` | `film_comedy` | | ✓ | | 电影主奖 2 |
| 3 | `best_film_actor_drama` | 剧情片最佳男主角 | Best Actor – Drama | `acting_directing` | `movie` | `film_drama` | ✓ | ✓ | ✓ | 肖像廊 #1 |
| 4 | `best_film_actress_drama` | 剧情片最佳女主角 | Best Actress – Drama | `acting_directing` | `movie` | `film_drama` | ✓ | ✓ | ✓ | 肖像廊 #2 |
| 5 | `best_film_actor_comedy` | 音乐/喜剧类最佳男主角 | Best Actor – Musical or Comedy | `acting_directing` | `movie` | `film_comedy` | ✓ | ✓ | ✓ | 肖像廊 #3 |
| 6 | `best_film_actress_comedy` | 音乐/喜剧类最佳女主角 | Best Actress – Musical or Comedy | `acting_directing` | `movie` | `film_comedy` | ✓ | ✓ | ✓ | 肖像廊 #4 |
| 7 | `best_film_supporting_actor` | 电影最佳男配角 | Best Supporting Actor – Motion Picture | `acting_directing` | `movie` | `null` | ✓ | | ✓ | 跨赛道合并；肖像廊 #5 |
| 8 | `best_film_supporting_actress` | 电影最佳女配角 | Best Supporting Actress – Motion Picture | `acting_directing` | `movie` | `null` | ✓ | | ✓ | 跨赛道合并；肖像廊 #6 |
| 9 | `best_director` | 最佳导演 | Best Director | `feature` | `movie` | `null` | | ✓ | | 下排 `2×3` #1 |
| 10 | `best_screenplay` | 最佳剧本 | Best Screenplay | `craft` | `movie` | `null` | | | | 下排 `2×3` #2 |
| 11 | `best_animated_feature` | 最佳动画长片 | Best Animated Feature Film | `feature` | `movie` | `null` | | ✓ | | 下排 `2×3` #3（2007+） |
| 12 | `best_non_english_film` | 最佳非英语电影 | Best Non-English Language Film | `feature` | `movie` | `null` | | ✓ | | 含历年最佳外语片合并；#4 |
| 13 | `best_original_score` | 最佳原创配乐 | Best Original Score | `craft` | `movie` | `null` | | | | 下排 `2×3` #5 |
| 14 | `best_original_song` | 最佳原创歌曲 | Best Original Song | `craft` | `movie` | `null` | | | | 下排 #6 |
| 15 | `cinematic_box_office` | 电影与票房成就奖 | Cinematic and Box Office Achievement | `feature` | `movie` | `null` | | ✓ | | 2024+ 设立（第 81 届起），下排 #7 |
| 16 | `best_tv_drama` | 剧情类最佳剧集 | Best Television Series – Drama | `top` | `tv` | `tv_drama` | | ✓ | | 剧集主奖 1（`P4983` 剧集） |
| 17 | `best_tv_comedy` | 音乐/喜剧类最佳剧集 | Best Television Series – Musical or Comedy | `top` | `tv` | `tv_comedy` | | ✓ | | 剧集主奖 2 |
| 18 | `best_tv_limited` | 最佳限定剧/电视电影 | Best Limited Series or TV Movie | `top` | `tv` | `tv_limited` | | ✓ | | 剧集主奖 3（含 Miniseries） |
| 19 | `best_tv_actor_drama` | 剧情类最佳男主角 | Best TV Actor – Drama | `acting_directing` | `tv` | `tv_drama` | ✓ | ✓ | ✓ | 剧集肖像 #1 |
| 20 | `best_tv_actress_drama` | 剧情类最佳女主角 | Best TV Actress – Drama | `acting_directing` | `tv` | `tv_drama` | ✓ | ✓ | ✓ | 剧集肖像 #2 |
| 21 | `best_tv_actor_comedy` | 音乐/喜剧类最佳男主角 | Best TV Actor – Musical or Comedy | `acting_directing` | `tv` | `tv_comedy` | ✓ | ✓ | ✓ | 剧集肖像 #3 |
| 22 | `best_tv_actress_comedy` | 音乐/喜剧类最佳女主角 | Best TV Actress – Musical or Comedy | `acting_directing` | `tv` | `tv_comedy` | ✓ | ✓ | ✓ | 剧集肖像 #4 |
| 23 | `best_tv_actor_limited` | 限定剧最佳男主角 | Best TV Actor – Limited Series | `acting_directing` | `tv` | `tv_limited` | ✓ | ✓ | ✓ | 剧集肖像 #5 |
| 24 | `best_tv_actress_limited` | 限定剧最佳女主角 | Best TV Actress – Limited Series | `acting_directing` | `tv` | `tv_limited` | ✓ | ✓ | ✓ | 剧集肖像 #6 |
| 25 | `best_tv_supporting_actor` | 剧集最佳男配角 | Best Supporting Actor – Television | `acting_directing` | `tv` | `null` | ✓ | | ✓ | 跨赛道合并（2023 拆分为双奖完整保留）；#7 |
| 26 | `best_tv_supporting_actress` | 剧集最佳女配角 | Best Supporting Actress – Television | `acting_directing` | `tv` | `null` | ✓ | | ✓ | 跨赛道合并（2023 拆分为双奖完整保留）；#8 |
| 27 | `best_tv_standup_comedy` | 电视最佳单口喜剧表演 | Best Performance in Stand-Up Comedy on Television | `acting_directing` | `tv` | `null` | ✓ | | ✓ | 2024+ 设立（第 81 届起）；剧集肖像 #9 |

---

## 3. 共享 DTO 扩展与后端接口契约

### 3.1 `packages/shared/src/types.ts`（全部向后兼容增量字段）

- `AwardHonorCard`：新增 `mediaType?: MediaType`
- `AwardChronicleItem`：新增 `mediaType?: MediaType`
- `AwardCeremonySummary`：新增 `bestSeries?: AwardCeremonySummary['bestPicture']`（金球奖剧情类最佳剧集头奖，供 `OpticalYearRail` 6 列历届目录双头奖预览）
- `AwardCeremonyDetail`：新增：
  ```ts
  globeTrackWinners?: Partial<Record<GlobeTrackKey, AwardFilmQueueItem>>;
  dualBiggestWinners?: {
    movie: {
      tmdbId: number | null;
      titleZh: string | null;
      titleEn: string | null;
      wins: number;
      nominations: number;
    } | null;
    tv: {
      tmdbId: number | null;
      titleZh: string | null;
      titleEn: string | null;
      wins: number;
      nominations: number;
    } | null;
  };
  oscarOverlap?: {
    totalOverlapCount: number;
    items: {
      tmdbId: number | null;
      mediaId: number | null;
      titleZh: string | null;
      titleEn: string | null;
      oscarWins: number;
      oscarNominations: number;
      globeWins: number;
      isOscarBestPicture: boolean;
    }[];
  };
  ```
- `AwardFilmDossier`：新增：
  ```ts
  crossAwards?: {
    awardBody: AwardBody;
    ceremonyYear: number;
    ceremonyNumber: number;
    winsCount: number;
    nominationsCount: number;
  }[];
  ```

### 3.2 后端路由与服务改动清单（`apps/server/src/`）
1. **静态底库 `apps/server/src/data/golden-globes-seed-1996-2026.json`**：
   - 覆盖 **1996–2026（第 53–83 届，共 31 届）**；
   - 电影使用 Wikidata `P4947` / 剧集使用 `P4983` 进行介质消歧（严禁电影与剧集 TMDB ID 串库），保留年份合理性校验（排除未来重拍/同名错配）；
   - 写入标准化 `network`（剧集）与主要出品/发行商（电影），全量对齐简体中文片名（复用 TMDB 中文译名）；
   - 校验每届 5 大头奖齐备、无重复 `dedupeKey`、无异常空标题。
2. **`apps/server/src/routes/awards.ts`**：
   - 在 `GET /api/awards/ceremonies?body=golden_globes` 中补充 `bestSeries`（`best_tv_drama` 赢家）；
   - 在 `GET /api/awards/ceremonies/:year?body=golden_globes` 中计算：
     - `globeTrackWinners`（5 赛道头奖映射）
     - `dualBiggestWinners`（当届电影大赢家 + 剧集大赢家）
     - `networkBreakdown`（统一汇总电影主要出品方与剧集标准化 `network` 获奖数，取前 5 供玫瑰古铜光条使用）
     - `oscarOverlap`（按 `ceremony_year = year` 同年联查 `award_body = 'oscars'` 且 `media_type = 'movie'` 的重合获奖作品，按奥斯卡获奖数降序排列）
   - 在 `AwardHonorCard` 与 `AwardChronicleItem` 中输出 `mediaType`；
   - 在 `GET /api/awards/films/:tmdbId`（及片名兜底 `/api/awards/dossier`）中计算 `crossAwards`：
     - 当前作品为 `movie`：查同年 `oscars`（`ceremony_year = year`）；
     - 当前作品为 `tv`：放宽查 `emmys`（`ceremony_year IN (year - 1, year)`，取获奖数最高或最近一届）。
   - 确保 `best_director`、`best_screenplay`、`best_animated_feature`、`best_non_english_film`、`best_original_score`、`best_original_song` 均正确落入可展示分组，方便前端直接按 order 渲染 `2×3` 六格下区。
3. **`apps/server/src/services/awards-sync.ts`**：
   - 解除 `syncCeremony` 对 `'golden_globes'` 的守卫限制（当前第 843 行仅放行 `oscars` / `emmys`）；
   - 新增金球奖双属性（`P4947` 电影 + `P4983` 剧集）Wikidata SPARQL 查询与 Wikipedia + OpenAI-compatible 兜底解析（复用 `pickBestEmmyTvCandidate` 风格的年份防错配过滤与 `normalizeEmmyNetwork`）；
   - 保留既有 `isInAwardWindow('golden_globes')`（每年 1 月 1 日 – 1 月 20 日）。
4. **`apps/server/src/index.ts`**：
   - 启动时增加幂等初始化：`if (!hasAwardBodySeeded(db, 'golden_globes')) importAwardSeed(db, 'golden_globes')`；
   - 启动追新检查循环与每日 `03:20` cron 循环扩展为 `['oscars', 'emmys', 'golden_globes']`。
5. **无需改动**：`apps/server/src/services/tmdb.ts` 的 `AWARD_EXPAND_PRIORITY` 已包含 `['oscars', 'golden_globes', 'emmys']`，启动后扩库会自动按 **奥斯卡 → 金球奖 → 艾美奖** 优先级补全缺失条目。

---

## 4. 前端四屏架构与交互细节（`apps/web/src/`）

### 4.1 URL 参数规范
复用 `/discover/awards`：
- `?body=oscars|emmys|golden_globes`（切 `body` 时清洗不兼容参数：`year` / `category` / `film` / `filmTitle` / `title` / `track` / `medium` / `mediaType` / `tag` / `decade`）
- `?view=stage|chronicle`
- `?year=2025`
- `?medium=movie|tv`（默认 `movie`，与双半球 Hero 聚焦侧双向联动）
- `?track=film_drama|film_comedy|tv_drama|tv_comedy|tv_limited`
- `?film=<tmdbId>&mediaType=movie|tv`（打开档案抽屉时强制显式透传介质）

### 4.2 第一屏 · 双半球对映主舞台（新增 `GlobeDualHero.tsx`）
- **桌面端（`md+`）**：全出血 `bg-[#0B0C10]` 舞台，中间一条 **`1px` 垂直玫瑰古铜渐变光丝**（无边框、无斜切防锯齿风险）分隔为：
  - **左半球 · 电影（Cinema）** 与 **右半球 · 剧集（Television）**；
  - 聚焦半球 `flex-[2.6]` 展开完整届次大字（`82nd · 2025`）、头奖剧照、片名、主创/平台、获奖/提名数、多源评分药丸、`查看金球档案 →` / `▶ 预告片`，底部嵌轻量赛道切换（电影 2 轨 `剧情片 / 音乐 / 喜剧`；剧集 3 轨 `剧情类 / 音乐 / 喜剧 / 限定剧`，使用 `layoutId="globe-hero-track-line"` + `TAB_SPRING`）；
  - 伴随半球 `flex-[1]` 暗调展示另一介质的当届头奖（电影侧 `best_motion_picture_drama` / 剧集侧 `best_tv_drama`），底部极简指示条暗示点击即可平滑切换主半球并联动下方工作台。
- **移动端（`< md`）**：顶部单幅全出血剧照 + 底部「`电影` / `剧集`」弹簧分段器（`layoutId="globe-mobile-medium"`）+ 2/3 枚赛道切换条。

### 4.3 吸顶年份刻度尺与历届目录（复用 `OpticalYearRail.tsx`）
- 沿用玫瑰古铜指针刻度尺与居中无边框 6 列一屏历届目录弹窗；
- 当 `awardBody === 'golden_globes'` 且 `previewCeremony.bestSeries` 存在时，预览区并排展示当届「**电影 · 剧情片**」与「**剧集 · 剧情类**」双头奖。

### 4.4 第二屏 & 第三屏 · 12 列全出血展台与影剧荣誉殿堂（`GlobeGalaWorkbench.tsx`）
- **编年大标题区**：客观陈述当届届次（零 AI 浮夸腔），右侧并排最多获奖高光药丸（`电影最多获奖` 玫瑰古铜微光 + `剧集最多获奖` 冷银灰微光）。
- **通栏出品方 / 平台分布与同年奥斯卡重合行**（无真实数据时整体隐藏，禁止占位空态条）：
  - 5 阶玫瑰古铜比例光条（`#E5B39B` → `#C4836B` → `#936555` → `#6B4C42` → `#473D3B`）展示 Top 5 出品方/平台获奖分布，支持点击筛选展台目录；
  - 仅在当届存在真实重合赢家时，以单行克制胶囊展示同年奥斯卡亦获奖影片（点击打开电影档案抽屉，不放割裂的 `50/50` 竖线和右上角 `同年奥斯卡 ↗` 文字链接）。
- **建筑底线介质切换**：左对齐编号底线标题栏 + 玫瑰古铜 `layoutId` 底线滑块，严格按 `lang` 切换单语标签（中文 `01 全部` / `02 电影` / `03 剧集`，英文 `01 All` / `02 Film` / `03 TV`）。
- **12 列全出血展台与 16:9 缩略图目录（按 Gemini 定稿参考图）**：
  - 左 8 列：无边框全出血剧照展台（右上角 `01 / N` 计数、底左片名/获奖类别/白色 `查看金球档案 →` 按钮/单行真实多源评分、底右玫瑰古铜 `ApertureDial`）；
  - 右 4 列：无边框 16:9 缩略图目录（编号 + 片名 + 平台与奖提数 + 右侧档案直达 `↗`，激活项带左侧玫瑰古铜竖条与底部 `2px` 自动轮播进度条）；
  - H5 移动端（`< md`）：三专题统一采用满高无字剧照首屏与极简底线轨道切换条（金球奖为左侧紧凑 `电影 / 剧集` 切换 + 右侧底线赛道滑块）。
- **第三屏 · 荣誉殿堂（独立局部状态切换，不改 URL、不跳顶）**：
  - 右侧切换器仅显示 **`电影`** / **`剧集`**（英文 `Film` / `TV`），使用 `<LayoutGroup id="globe-honors-switcher">` 隔离 `layoutId` 投影；
  - 电影与剧集的 `3:4` 表演肖像廊统一 **`grid-cols-2 sm:grid-cols-3 lg:grid-cols-5`**，与奥斯卡/艾美奖卡片尺寸完全对齐；
  - **电影模式**：5 列 `3:4` 表演肖像廊 + 3 列 `16:9` 导演/特色/工艺剧照区（随历史设立项数自适应）；
  - **剧集模式**：5 列 `3:4` 表演肖像廊（保留 2023 双配角及 2024+ 单口喜剧奖）+ 3 列 `16:9` 剧集大奖卡片（`best_tv_drama` / `best_tv_comedy` / `best_tv_limited`）；
  - 高亮态使用无边框 + 收紧后的贴边玫瑰古铜阴影（`shadow-[0_10px_24px_-6px_rgba(0,0,0,0.82),0_0_12px_-2px_rgba(196,131,107,0.28)]`）+ `-translate-y-1` + 非命中项 `opacity-45`。

### 4.5 第四屏 · 双介质档案抽屉（增量升级 `OscarFilmDossierDrawer.tsx`）
- `api.ts`：`getAwardFilmDossier` 支持显式透传 `mediaType` 查询参数；
- 抽屉内部依据 `film.mediaType === 'tv'` 动态决定是否展示剧集元数据与 `SeriesDynastyArcChart`（不再写死仅 `awardBody === 'emmys'`）；
- 顶部剧照左上角：当 `dossier.crossAwards?.length > 0` 时渲染克制跨奖直达胶囊（如 `同年奥斯卡 3 奖 ↗` / `同年艾美奖 4 奖 ↗`），点击切换至对应奖项与届次并保留 `film` + `mediaType`；
- 保持既有无框 `1.5px` 竖光缝列表、移动端 `vaul` 防圆角畸变与 `TrailerModal` Portal 叠层守卫。

### 4.6 全站入口解锁
- `apps/web/src/pages/AwardsPage.tsx`：解锁顶部三强胶囊中的 `golden_globes`（移除 `disabled` 与 `筹备中`），补充 `handlePrefetchBody('golden_globes')` 及 `medium` / `mediaType` 参数透传；
- `apps/web/src/pages/DiscoverPage.tsx`：顶部三大奖项典藏横幅升级为 `md:grid-cols-3` 三列并排入口（香槟金奥斯卡 / 暖钛银艾美奖 / 玫瑰古铜金球奖）。

---

## 5. 分阶段自治实施与验收清单（新 Session 自动连续执行，每步必自检）

> **执行约定**：连续完成 **Stage 1 → Stage 2 → Stage 3**，无需在阶段间停下等待确认；每完成一步必须自动执行对应自检/验证并在通过后才推进下一步；仅在遇到需人工介入的真实阻塞（如缺失外部密钥/代理不可用/数据来源冲突无法自动消歧）时暂停询问用户。

- **Stage 1 · 共享层、离线静态底库与后端接口（硬性数据与分类准确性门禁）**
  1. 补齐 `packages/shared/src/taxonomy.ts`（`GlobeTrackKey`、`GLOBE_TRACKS`、`GOLDEN_GLOBE_CATEGORIES` 含 2007+ 动画长片、2024+ 票房成就奖与单口喜剧奖）与 `types.ts` 增量字段；
  2. 生成并离线核验 `apps/server/src/data/golden-globes-seed-1996-2026.json`（第 53–83 届，逐年对齐官方实际颁发分类、含 2023 双剧集配角、TMDB 电影/剧集介质消歧与年份防错配、标准化 `network`/出品方、全量简体中文片名对齐）；
  3. 改造 `apps/server/src/routes/awards.ts`、`apps/server/src/services/awards-sync.ts`、`apps/server/src/index.ts`；
  4. 新增后端 `node --test` 集成测试覆盖：金球奖种子幂等导入、同 TMDB ID 影剧隔离、历史年份分类一致性、`oscarOverlap` 风向标匹配、`crossAwards`（电影同年奥斯卡 + 剧集 `year-1/year` 艾美奖）；
  5. **Stage 1 自动自检门禁**：运行离线数据核验脚本（核对每届 5 大头奖齐备、分类与年份严格匹配、无重复 `dedupeKey`、无空标题、无 `movie`/`tv` 错配）+ `pnpm typecheck` + `pnpm test`，全绿后自动进入 Stage 2。
- **Stage 2 · 前端金球奖专属 UI 与全站解锁**
  1. `apps/web/src/lib/api.ts` 补齐 `mediaType` 参数透传；
  2. 新增 `GlobeDualHero.tsx` 与 `GlobeGalaWorkbench.tsx`（含无框阴影高亮、自适应网格、`layoutId` + `TAB_SPRING`）；
  3. 增量升级 `AwardsPage.tsx`、`OpticalYearRail.tsx`、`OscarFilmDossierDrawer.tsx`、`DiscoverPage.tsx`；
  4. **Stage 2 自动自检门禁**：运行 `pnpm typecheck` + `pnpm build`，检查无边框违规、无动态切换 `modal`、URL `mediaType` 全链路透传无遗漏，全绿后自动进入 Stage 3。
- **Stage 3 · 全量验证与文档收尾**
  1. 运行 `pnpm typecheck`、`pnpm test`、`pnpm build`；
  2. 桌面（1440px / 1920px）+ 移动端（390px）+ 公网只读模式 E2E 走查（覆盖双半球切换、风向标跳转、1996–2006 / 2007–2023 / 2023 / 2024–2026 真实分类自适应展示、无边框高亮、同 ID 抽屉隔离、跨奖胶囊与 `vaul` 叠层关闭）；
  3. 更新 `AGENTS.md` 进度记录与本规范顶部状态为「已实施并上线」，输出简洁验收报告。
