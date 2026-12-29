# Cinebox 艾美奖（Primetime Emmy Awards）专题设计与实现规范

> **文档状态**：**已实施并上线（2026-12-29）**——31 届（1996–2026，4,380 条）静态底库、9 月追新适配器（含 `pickBestEmmyTvCandidate()` 防未来重拍剧 TMDB 错配与可选 `seasonNumber`）、简体中文片名对齐、自然编辑文案及多奖项优先扩库（奥斯卡 → 金球奖 → 艾美奖）均已落地。实机终版：**暖钛银主题**（`#F4F0E8` / `#DBD6CB` / `#9E9990`，观众评分 `#9BA7B8`）、**斜切三屏 Hero**（`112px` 斜边 + `#0B0C10` SVG 遮罩防锯齿白缝 + H5 滑动过渡）、**电视网获奖比例条 + 统一三赛道（`01 剧情 / 02 喜剧 / 03 限定剧`）自动轮播分栏展台**（编剧/客串与全部工艺卡默认全展开；工艺卡保留并列/分项多赢家；右侧列表悬停背景与左侧指示条统一 `layoutId` + `TAB_SPRING` 滑移）、**基于 `tv_seasons` 资格窗口（`(Y-1)-06-01 ~ Y-05-31`）精准匹配的参评季号与播映年（`第 N 季 · YYYY`）**、**无框双层阴影卡片**（底部实色封口防白条）、**共用 4 章节均衡年鉴档案抽屉**（支持 `GET /api/awards/dossier` 片名兜底、移动端无单边 `border-t` + Hero `maskImage` + 上层 `TrailerModal` Portal `z-[130]` 叠层关闭修复）及**居中无边框 6 列一屏历届目录弹窗**（与奥斯卡共用）。  
> **存放路径**：`docs/design-specs/emmys/`（配套 4 张参考图 `refs/01~04.jpg` 与极细原子图标 `assets/emmy-atom-minimal.svg`）。  
> **定位**：Cinebox「三大奖项典藏（奥斯卡 / 艾美奖 / 金球奖）」第二篇章。在严格对齐 Cinebox 外层影院外壳与奥斯卡既有骨架的前提下，通过「冷铂银蓝」主题色系与面向多季剧集的专属交互（三赛道导播切台、电视网厂牌格局、赛道分栏荣誉殿堂、剧集跨季王朝曲线），建立清晰且高级的品类区分。

---

## 0. 评审定稿与前置底座状态（2026-12-29）

### 0.1 已完成且无需重复改造的底座（直接复用）
以下公共基础设施已于 2026-12-29 在仓库内完成重构并经 `pnpm typecheck`、`pnpm test`（31/31）、`pnpm build` 验证通过，**新 session 严禁推倒重做**：

- **共享层 `@cinebox/shared`（`packages/shared/src/taxonomy.ts`、`types.ts`）**：
  - `AwardBody = 'oscars' | 'emmys' | 'golden_globes'` 与 `AWARD_BODIES`；
  - `AWARD_BODY_META` 注册表（已含 `emmys`：`defaultMediaType: 'tv'`、`topCategoryKeys: ['best_drama_series', 'best_comedy_series', 'best_limited_series']`、`estimateCeremonyNumber: (y) => y - 1948`）及 `parseAwardBody`、`getAwardBodyMeta`、`getAwardCategoryMap`、`getAwardCategoryDef`、`getAwardChronicleCategories`、`isTopAwardCategory`、`getDefaultMediaTypeForAward`；
  - DTO 可选扩展字段：`AwardFilmQueueItem.{track, network}`、`AwardHonorCard.track`、`AwardNominationItem.{track, seasonNumber}`、`MediaAwardBadge.{mediaType, isTopWinner}`、`PersonDetail.awardsByBody`。
- **SQLite Schema（`apps/server/src/db/migrations.ts`）**：
  - `award_ceremonies`、`media_awards`、`award_film_notes` 三表 `CHECK` 约束已支持 `('oscars', 'emmys', 'golden_globes')`（存量旧库启动时自动无损事务重建）；
  - `media_awards` 已新增可选列 `track TEXT`、`network TEXT`、`season_number INTEGER`。
- **后端服务与路由（`apps/server/src/`）**：
  - `services/awards-seed.ts`：`buildAwardDedupeKey` 已区分 `tmdb-tv:${id}` 并对非奥斯卡的 `acting_directing` / 导演 / 编剧 / 客串自动拼接人物与 `characterOrNote`（单集名），防止同剧同届多提名被覆盖；`upsertCeremonyAndAwards`、`resolveAwardSeedPath`、`importAwardSeed`、`hasAwardBodySeeded` 已全面泛化；`reconcileAndComputeHighlights` 已优先使用标准化 `network` 统计厂牌；
  - `routes/awards.ts`、`routes/people.ts`：`filmGroupKey` 已包含 `media_type`；`GET /api/awards/films/:tmdbId` 已支持 `?mediaType=movie|tv` 或按奖项默认媒体类型查询（不再写死 `'movie'`）；`GET /api/awards/ceremonies` / `:year` / `chronicle` 已动态读取 `topCategoryKeys` 与 `category_group === 'acting_directing'`；`getPersonAwardSummaries` 已支持返回 `awardsByBody`；
  - `services/awards-sync.ts`、`services/job-worker.ts`、`services/ai.ts`、`routes/admin.ts`：已支持可选 `awardBody` 与 `mediaType`；`isInAwardWindow('emmys')` 已预留每年 9 月 10–30 日窗口。
- **前端换肤与跨页联动（`apps/web/src/`）**：
  - `index.css` 已落地 `--emmy-platinum-*`（`#C8DFF2` / `#94B8D8` / `#526D85`）、`--globe-bronze-*` 与 `[data-award-theme="oscars" | "emmys" | "golden_globes"]` 语义变量 `--award-accent-*`；艾美主题下观众缘语义色 `--award-audience-color` 已调为中性银白 `#D4D4D8` 以拉开与冷铂银的区分度；
  - `components/awards/AwardBodyIcon.tsx` 已内联 `EmmyAtomIcon`（来自 `assets/emmy-atom-minimal.svg`）与 `GlobeMeridianIcon`；
  - `ApertureDial`、`FocusScaleAndMatrix`、`PrecisionLightSlits`、`PersonAwardArcChart`、`OpticalYearRail`、`WinningFilmsShowcase`、`OscarFilmDossierDrawer`（同时导出别名 `AwardDossierDrawer`）已全部切换至语义变量，且 **5 处 Portal 节点**（抽屉 PC/Mobile、光轨 Popover/Mobile、光丝 Tooltip）均已显式透传 `data-award-theme={awardBody}`；
  - `DetailPage.tsx` 与 `PersonDetailPage.tsx` 已支持多奖项徽标着色、对应图标与携带 `?body=` 回跳。

### 0.2 本期必守的 6 项定稿红线
1. **赛季归属年规避罢工双届冲突**：受 2023 年好莱坞罢工影响，第 75 届艾美奖于 2024 年 1 月举办、第 76 届于 2024 年 9 月举办。`award_ceremonies` 唯一约束为 `UNIQUE(award_body, ceremony_year)`，因此 **`ceremony_year` 一律存赛季归属年**（第 75 届 = `2023`，第 76 届 = `2024`，与参考图 4 一致）。界面届次号一律优先读取库内 `ceremony_number`（兜底 `estimateCeremonyNumber`）。
2. **标准化 `network` 首播厂牌字段**：实测本地 TV 条目的 TMDB `studios_json` 混杂制作公司（如 `Shōgun` 为 `["FX","Hulu","FX Productions",...]`，`The Bear` 为 `["Hulu","FX Productions"]`）。艾美底库与聚合必须写入并优先统计标准化 `network`（`HBO` / `FX` / `Netflix` / `Apple TV+` / `Hulu` / `AMC` / `ABC` / `NBC` / `CBS` / `FOX` / `Prime Video` / `Showtime` / `Disney+` 等），严禁盲取 `studios_json.slice(0, 2)`。
3. **档案抽屉「当届 vs 累计」口径分离 + 季号诚实原则**：
   - **顶部 `ApertureDial` 与左栏获奖/提名明细**：严格绑定**当前选中届次**（如 `75th · 2023`）；
   - **右栏「剧集跨季艾美轨迹」头部**：展示**全剧累计 `XX 冠 / YY 提 · 跨 N 届`**；
   - **季号标注**：仅在数据库 `season_number != null` 时渲染 `S1 / S2 / S3 / S4`，否则诚实展示 `届次 · 年份`（如 `70th · 2018`），**严禁按年份顺排猜测季号**。
4. **参考图取舍与响应式防碰撞**：
   - 仅沿用 `refs/01` 的 Cinebox 真实顶栏与外壳，**忽略 `refs/02` 顶栏、`refs/03` 顶栏与底部分页条、`refs/04` 左侧边栏**；
   - **严禁伪造元数据**：`refs/04` 视频缩略图右上角的示例时长编码时必须去除；授奖词仅在库内存在真实文案时渲染；
   - 第一屏右下角三赛道 16:9 切台卡仅在 **`xl+`（≥1280px）** 停靠右下角并约束左侧文案宽度防重叠，`md–xl` 与移动端收起为 Hero 底部紧凑三胶囊。
5. **第三屏固定 5 列肖像 + 编剧进 16:9 工艺区**：
   - 上排固定 **5 列 `3:4` 肖像**（最佳男主角、最佳女主角、最佳导演、最佳男配角、最佳女配角），保持整齐比例；
   - 剧集编剧常为多人合写且缺单人头像，统一将「**最佳编剧**」放在下排 `16:9` 客串与工艺剧照卡首位；
   - 工艺区右上角若保留「展开全部 / 收起」按钮，必须接通真实的原位展开/折叠状态（默认展示前 8 项或全部按需），不留空按钮。
6. **切台参数清洗与跨页入口升级**：
   - 在顶部胶囊切换 `body`（`oscars` ↔ `emmys`）时，自动重置不兼容参数（`year` / `category` / `film` / `title` / `track` / `tag` / `decade`）；
   - 抽屉 URL 参数统一写 `film=<tmdbId>`（读取兼容 `title`）；
   - 同步升级 `apps/web/src/pages/DiscoverPage.tsx` 顶部典藏横幅为多奖项入口（奥斯卡 + 艾美奖双入口或三大奖项典藏横幅）。

---

## 1. 设计资产清单（Design References & Assets）

| 文件路径 | 覆盖视图 | 核心参考点 |
| --- | --- | --- |
| `refs/01-emmys-hero-stage.jpg` | 第一屏 · 主舞台与吸顶光轨 | Cinebox 真实顶栏融合、三奖项胶囊、冷铂银届次字阶、多源评分药丸、右下角三赛道切台卡、Hero 下方吸顶 `OpticalYearRail` |
| `refs/02-emmys-editorial-stage.jpg` | 第二屏 · 全宽巨幕展台与 16:9 胶片坞 | 沿用 `WinningFilmsShowcase` 全宽巨幕结构、电视网厂牌格局高光药丸、浮层冷铂银 `ApertureDial`、底部带赛道筛选的 16:9 胶片坞（*忽略图中 AI 幻觉顶栏*） |
| `refs/03-emmys-lower-honors.jpg` | 第三屏 · 赛道分栏表演与工艺殿堂 | 标题右侧三赛道药丸切换、5 列 `rounded-2xl` 3:4 人物卡双向聚光灯、4 列 `rounded-2xl` 16:9 编剧/客串与工艺剧照卡（*忽略图中 AI 幻觉顶栏与底部分页条*） |
| `refs/04-emmys-series-dossier-drawer.jpg` | 剧集专属艾美档案抽屉 | 对齐 `AwardDossierDrawer` 7:5 无边框年鉴排版、左栏 1.5px 冷铂银光缝获奖明细 + 单轴焦距标尺、右栏多届跳转 + 剧集跨季艾美轨迹 + 预告片段（*忽略图中左侧边栏与假时长角标，并修正为「当届明细 vs 右栏全剧累计」*） |
| `assets/emmy-atom-minimal.svg` | 艾美奖极细线框原子徽标 | `1.35px` 极细线框三轨原子图腾（已内联至 `AwardBodyIcon.tsx` 的 `EmmyAtomIcon`） |

---

## 2. 三大奖项视觉差异化矩阵（CSS 变量已落地）

挂载于 `AwardsPage` 根节点及全部 Portal 节点的 `data-award-theme="oscars" | "emmys" | "golden_globes"`：

| 维度 | 奥斯卡 Oscars（已上线） | 艾美奖 Emmys（本期落地） | 金球奖 Golden Globes（规划中） |
| --- | --- | --- | --- |
| **主题意象** | 电影节年鉴 × 莱卡光学精密 | 黄金档剧集典藏 × 建筑冷铂银 | 午夜晚宴 × 玫瑰古铜子午线 |
| `--award-accent-bright` | `#E8CF9C`（香槟亮金） | `#C8DFF2`（冷铂冰银） | `#E5B39B`（暖玫瑰亮铜） |
| `--award-accent-primary` | `#D4B475`（香槟金） | `#94B8D8`（冷铂银蓝） | `#C4836B`（玫瑰古铜） |
| `--award-accent-muted` | `#8E774D` | `#526D85` | `#7A4E3E` |
| `--award-audience-color` | `#9BA7B8`（冷银） | `#D4D4D8`（中性银白，防撞色） | `#9BA7B8`（冷银） |
| **核心图腾** | `OscarLaurelIcon` | `EmmyAtomIcon` | `GlobeMeridianIcon` |
| **赛道结构** | 单一电影主轴 | **三赛道并行**（剧情 / 喜剧 / 限定剧） | 双介质 × 双赛道矩阵 |

---

## 3. 艾美奖标准品类字典（`EMMY_CATEGORIES`，目标 28–30 项）

在 `packages/shared/src/taxonomy.ts` 中新增 `EMMY_CATEGORIES` 并挂载到 `AWARD_BODY_META.emmys.categories` 与 `AWARD_CATEGORY_MAPS.emmys`。所有非主奖的表演/导演/编剧/客串项均设置 `allowMultiplePerTitle: true`：

| `category_key` | 中文名 | 英文名 | `group` | `track` | 肖像 | 纵览 | 多人同剧 | Wikidata 方向 / 说明 |
| --- | --- | --- | --- | --- | :---: | :---: | :---: | --- |
| `best_drama_series` | 剧情类最佳剧集 | Outstanding Drama Series | `top` | `drama` | | ✓ | | 剧情赛道头奖 |
| `best_comedy_series` | 喜剧类最佳剧集 | Outstanding Comedy Series | `top` | `comedy` | | ✓ | | 喜剧赛道头奖 |
| `best_limited_series` | 最佳限定剧 | Outstanding Limited or Anthology Series | `top` | `limited` | | ✓ | | 含历年 Miniseries 更名合并 |
| `best_drama_directing` | 剧情类最佳导演 | Directing for a Drama Series | `acting_directing` | `drama` | ✓ | ✓ | ✓ | 肖像第 3 位（或按需排第 1） |
| `best_drama_actor` | 剧情类最佳男主角 | Lead Actor in a Drama Series | `acting_directing` | `drama` | ✓ | ✓ | ✓ | |
| `best_drama_actress` | 剧情类最佳女主角 | Lead Actress in a Drama Series | `acting_directing` | `drama` | ✓ | ✓ | ✓ | |
| `best_drama_supporting_actor` | 剧情类最佳男配角 | Supporting Actor in a Drama Series | `acting_directing` | `drama` | ✓ | | ✓ | |
| `best_drama_supporting_actress` | 剧情类最佳女配角 | Supporting Actress in a Drama Series | `acting_directing` | `drama` | ✓ | | ✓ | |
| `best_comedy_directing` | 喜剧类最佳导演 | Directing for a Comedy Series | `acting_directing` | `comedy` | ✓ | | ✓ | |
| `best_comedy_actor` | 喜剧类最佳男主角 | Lead Actor in a Comedy Series | `acting_directing` | `comedy` | ✓ | ✓ | ✓ | |
| `best_comedy_actress` | 喜剧类最佳女主角 | Lead Actress in a Comedy Series | `acting_directing` | `comedy` | ✓ | ✓ | ✓ | |
| `best_comedy_supporting_actor` | 喜剧类最佳男配角 | Supporting Actor in a Comedy Series | `acting_directing` | `comedy` | ✓ | | ✓ | |
| `best_comedy_supporting_actress` | 喜剧类最佳女配角 | Supporting Actress in a Comedy Series | `acting_directing` | `comedy` | ✓ | | ✓ | |
| `best_limited_directing` | 限定剧最佳导演 | Directing for a Limited Series | `acting_directing` | `limited` | ✓ | | ✓ | |
| `best_limited_actor` | 限定剧最佳男主角 | Lead Actor in a Limited Series | `acting_directing` | `limited` | ✓ | ✓ | ✓ | |
| `best_limited_actress` | 限定剧最佳女主角 | Lead Actress in a Limited Series | `acting_directing` | `limited` | ✓ | ✓ | ✓ | |
| `best_limited_supporting_actor` | 限定剧最佳男配角 | Supporting Actor in a Limited Series | `acting_directing` | `limited` | ✓ | | ✓ | |
| `best_limited_supporting_actress` | 限定剧最佳女配角 | Supporting Actress in a Limited Series | `acting_directing` | `limited` | ✓ | | ✓ | |
| `best_drama_writing` | 剧情类最佳编剧 | Writing for a Drama Series | `craft` | `drama` | | ✓ | ✓ | 置于下排工艺区首位 |
| `best_comedy_writing` | 喜剧类最佳编剧 | Writing for a Comedy Series | `craft` | `comedy` | | | ✓ | 置于下排工艺区首位 |
| `best_limited_writing` | 限定剧最佳编剧 | Writing for a Limited Series | `craft` | `limited` | | | ✓ | 置于下排工艺区首位 |
| `best_drama_guest_actor` | 剧情类最佳客串男演员 | Guest Actor in a Drama Series | `craft` | `drama` | | | ✓ | 创意艺术艾美奖 |
| `best_drama_guest_actress` | 剧情类最佳客串女演员 | Guest Actress in a Drama Series | `craft` | `drama` | | | ✓ | 创意艺术艾美奖 |
| `best_comedy_guest_actor` | 喜剧类最佳客串男演员 | Guest Actor in a Comedy Series | `craft` | `comedy` | | | ✓ | 创意艺术艾美奖 |
| `best_comedy_guest_actress` | 喜剧类最佳客串女演员 | Guest Actress in a Comedy Series | `craft` | `comedy` | | | ✓ | 创意艺术艾美奖 |
| `best_cinematography` | 最佳摄影 | Outstanding Cinematography | `craft` | | | | | 合并单机位/半小时/一小时 |
| `best_editing` | 最佳剪辑 | Outstanding Picture Editing | `craft` | | | | | 合并主类剪辑 |
| `best_music_composition` | 最佳配乐 | Outstanding Music Composition | `craft` | | | | | 原创剧集配乐 |
| `best_casting` | 最佳选角 | Outstanding Casting | `craft` | | | | | 剧情/喜剧/限定剧选角 |
| `best_production_design` | 最佳美术指导 | Outstanding Production Design | `craft` | | | | | |
| `best_costume_design` | 最佳服装设计 | Outstanding Costumes | `craft` | | | | | |
| `best_visual_effects` | 最佳视觉效果 | Outstanding Visual Effects | `craft` | | | | | |
| `best_sound` | 最佳音效 | Outstanding Sound | `craft` | | | | | 合并混音/剪辑 |

> **说明**：`best_drama_writing` 等编剧与客串项按 `track` 归属；在第三屏切换赛道时，下排优先展示该赛道编剧 + 客串，再补当届通用视听工艺（无 `track` 的摄影/剪辑/配乐/选角/美术/服装/视效/音效）。

---

## 4. 核心路由与四大视图详述

### 4.1 URL 路由与状态参数
复用 `/discover/awards`：
- `?body=oscars|emmys`（默认 `oscars`；切 `body` 时清空不兼容参数）
- `?view=stage|chronicle`（`届次舞台` / `按奖项纵览`）
- `?year=2024`（赛季归属年，艾美奖如 `2024` 代表第 76 届）
- `?track=drama|comedy|limited`（仅艾美奖生效，默认 `drama`）
- `?film=<tmdbId>`（打开档案抽屉；读取兼容 `title`）

### 4.2 悬浮子顶栏双胶囊
- **左侧三强胶囊**：`奥斯卡 Oscars` | `艾美奖 Emmys`（本期解锁）| `金球奖`（置灰 `筹备中`）。激活项为纯白实心胶囊 + 对应主题色 `AwardBodyIcon`。
- **右侧双视图胶囊**：`届次舞台` | `按奖项纵览`，激活项使用 `bg-[var(--award-accent-bright)] text-[#0B0C10]`。

### 4.3 第一屏 · 主舞台与三赛道导播切台（`refs/01`）
- 沿用奥斯卡全出血 Hero 容器与冷铂银环境微光（`--award-accent-ambient`）。
- 左侧：`EmmyAtomIcon` + `艾美奖 · 年度典藏` + `font-extralight` 届次大字（如 `76th · 2024`）+ 赛道眉标 + 剧名/英文副标 + `标准化厂牌 · X 项获奖 / Y 项提名` + 真实多源评分药丸 + `展开艾美档案 →` / `▶ 预告片`。
- **三赛道切台卡（3-Track Channel Dock）**：
  - `xl+`（≥1280px）停靠 Hero 右下角并约束左文最大宽度防止重叠：3 张 `rounded-xl` 16:9 迷你剧照卡（`剧情 Drama` / `喜剧 Comedy` / `限定剧 Limited`）；
  - `md–xl` 与移动端降级为 Hero 底部独立一行紧凑三胶囊。
  - 点击即时切换 Hero 剧照、标题、评分、CTA 与 URL `track`。
- 吸顶 `OpticalYearRail` 紧贴 Hero 下方，冷铂银指示针；弹窗每届卡片展示当届剧情类头奖剧名（可附 `network` 微字）。

### 4.4 第二屏 · 全宽巨幕展台与 16:9 胶片坞（`refs/02`）
- **顶部编年标题与厂牌格局**：左侧当届提要大标题；右侧高光药丸含 `最大赢家` + `厂牌格局`（如 `FX 18 / HBO 14 / Netflix 11`，点击厂牌可快速过滤或高亮胶片坞对应剧集）。
- **全宽巨幕展台**：复用 `WinningFilmsShowcase`，浮层冷铂银 `ApertureDial` 展示当届 `获奖数 / 提名数`。
- **底部 16:9 胶片坞**：轨道上方新增一行紧凑赛道筛选药丸：`全部` | `剧情` | `喜剧` | `限定剧`。

### 4.5 第三屏 · 赛道分栏表演与工艺殿堂（`refs/03`）
- 标题右侧三赛道药丸切换：`剧情类 Drama` | `喜剧类 Comedy` | `限定剧 Limited`（默认跟随第二屏当前选中剧集所在赛道，也可手动切换）。
- **上排（固定 5 列 `3:4` 竖版肖像）**：当前赛道最佳男主、最佳女主、最佳导演、最佳男配、最佳女配；保持与第二屏的双向聚光灯联动。
- **下排（4 列 `16:9` 剧照卡）**：当前赛道最佳编剧（首位）+ 客串演出 + 视听工艺；卡片数 > 8 时右上角提供「展开全部 / 收起」按钮（原位切换）。

### 4.6 剧集专属艾美档案抽屉（`refs/04`）
- 复用 `AwardDossierDrawer`（PC Portal 右侧滑入 / 移动 `vaul` `z-[60]`）。
- 顶部 Banner：左上角当届胶囊（点击跳该届舞台），右上角 `进入片库完整详情 ↗`（仅 `mediaId != null`）+ 关闭；左下角剧名、`厂牌 · 赛道 · 季数/状态 · 播映年份`；右下角浮层冷铂银 `ApertureDial`（**严格展示当前选中届次**）。
- 主体 7:5 无边框双栏：
  - **左 7 列**：授奖词（仅库内真实存在时）→ **当届获奖**（1.5px 冷铂银光缝双列）→ **当届提名** → `PrecisionFocusScale`（冷铂银学院派 vs 中性银白 `#D4D4D8` 观众缘）。
  - **右 5 列**：
    1. **多届年份快捷胶囊**（点击切换查看该剧不同届次的当届明细）；
    2. **剧集跨季艾美轨迹（Series Dynasty Arc）**：头部展示「**全剧累计 XX 冠 / YY 提 · 跨 N 届**」；极简曲线横轴为届次/年份，节点仅在 `seasonNumber != null` 时标注 `S1/S2/...`；若为单届限定剧无多届轨迹，则自动回落展示 `PersonAwardArcChart` 主创轨迹；
    3. **预告与高光片段**：真实 YouTube 预告卡片（**严禁伪造时长角标**）。

### 4.7 第二视图 · 按奖项纵览（Chronicle Gallery）
完全复用奥斯卡海报墙布局（PC 6 列 / 移动 3 列），筛选药丸自动读取 `getAwardChronicleCategories('emmys')`，支持 `全部汇总` 与个人已看进度。

---

## 5. 数据底座、9 月自动追新与接口增量契约

### 5.1 静态底库与离线校验脚本
- 建议范围：首选对标奥斯卡做 **30 届（1996–2025，第 48–77 届）**，或先交付近 20 届（2006–2025）确保数据准确度后再向前回填。
- 文件位置：`apps/server/src/data/emmys-seed-<from>-<to>.json`（`resolveAwardSeedPath('emmys')` 已支持按 `emmys-seed-*.json` 自动发现）。
- 离线校验要点：
  - Wikidata TV 剧集属性为 **`P4983`**（电影为 `P4947`），人物为 `P4985`，IMDb 为 `P345`；
  - 统一使用 `fetchExternal` + 合规 `User-Agent`；
  - 强制映射 `ceremony_year` 为赛季归属年（75th = `2023`、76th = `2024`）；
  - 为每条记录规范化填充 `track` 与 `network`（仅在有可靠来源时填充 `seasonNumber`）；
  - 与本地 `media_items` 按 `(tmdb_id, 'tv')` 联合对齐，未入库剧集可通过 `awards_media_sync` 队列渐进补全。

### 5.2 每年 9 月自动追新
- 在 `apps/server/src/services/awards-sync.ts` 实现艾美奖适配器（`syncCeremony(year, { body: 'emmys' })`）：
  - 主链路 Wikidata SPARQL（`P4983` / `P345` / `P4985`）；
  - 兜底链路 Wikipedia + OpenAI 兼容 JSON 提取 + TMDB `/search/tv`；
  - 接入 `apps/server/src/index.ts` 的 `03:20` 错峰定时任务与开机补偿（窗口期直接复用已有的 `isInAwardWindow('emmys')`，每年 9 月 10–30 日）。
- `apps/server/src/index.ts` 在 `hasAwardBodySeeded(db, 'emmys')` 为 `false` 且种子文件存在时执行幂等导入。

### 5.3 REST API 增量扩展（全部可选，保持奥斯卡零破坏）
- `AwardCeremonyDetail`（`GET /api/awards/ceremonies/:year?body=emmys`）新增可选字段：
  - `trackWinners?: Partial<Record<'drama' | 'comedy' | 'limited', AwardFilmQueueItem>>`（供第一屏三赛道切台卡使用）；
  - `networkBreakdown?: { network: string; wins: number; nominations: number }[]`（供第二屏厂牌格局药丸与筛选使用）。
- `AwardFilmDossier`（`GET /api/awards/films/:tmdbId?body=emmys&year=...`）新增可选字段：
  - `cumulativeTotals?: { winsCount: number; nominationsCount: number; editionsCount: number }`；
  - `seriesArc?: { ceremonyYear: number; ceremonyNumber: number; seasonNumber: number | null; winsCount: number; nominationsCount: number }[]`。

---

## 6. 4 步增量实施路线（供新 Session 执行）

1. **Step 1 · 品类字典与离线种子**：补充 `EMMY_CATEGORIES` 与 `AWARD_CATEGORY_MAPS.emmys`；生成并校验 `apps/server/src/data/emmys-seed-*.json`（确保 75th/76th 年份无冲突、标准化 `network`、`track`、`dedupe_key`）。
2. **Step 2 · 后端增量接口与 9 月追新**：在 `routes/awards.ts` 输出 `trackWinners`、`networkBreakdown`、`cumulativeTotals`、`seriesArc`；在 `awards-sync.ts` 补齐艾美奖 `P4983` 追新适配器并接入 `index.ts` 定时/开机补偿与种子自动导入；补充单测。
3. **Step 3 · 艾美四屏 UI 与入口升级**：在 `AwardsPage.tsx` 解锁艾美切台并处理切台参数清洗；实现三赛道切台卡（`xl+` 右下角 / `md–xl` 下沉胶囊）、厂牌格局药丸与胶片坞赛道筛选、第三屏赛道分栏（5 列肖像 + 编剧进工艺区 + 展开/收起）、`SeriesDynastyArcChart` 跨季轨迹（含单季回落主创轨迹）；升级 `DiscoverPage.tsx` 顶部横幅为多奖项入口。
4. **Step 4 · 验收与回归**：运行 `pnpm typecheck`、`pnpm test`、`pnpm build`；桌面端（`1440×900`）与移动端（`390×844`）及 `READ_ONLY_MODE=true` 实机检查奥斯卡与艾美奖双主题切换、Portal 换肤与零假数据红线。
