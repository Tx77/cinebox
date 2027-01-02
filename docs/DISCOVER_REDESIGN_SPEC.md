# 专题频道（`/discover`）全面升级设计与技术改造方案

> **状态**：方案已定稿（已合入 DB 实测评审与红线修正），按里程碑 `A1 → A2 → B1 → B2` 自治实施与跨机接力。  
> **参考红线**：实施前请同时遵循 `AGENTS.md` 第 4 节及 `.agents/skills/cinebox-ui-rules/SKILL.md` 中的全部视觉、动效与性能红线。

---

## 1. 现状诊断与升级目标

当前 `/discover` 页面已上线三大奖项入口（`DiscoverAwardsTriptych`），其视觉语言已达到 Criterion / MUBI 级暗黑策展水准；但页面的其余部分仍停留在早期版本，存在三个核心短板：

1. **视觉代差与拼装感**：上下五个板块均为等大均分网格 + 重复的暗底贴字卡，且残留旧版 `border-white/15` / `border-white/20` 描边与 `text-[10px]` / `text-[11px]` 超小字号，与 `DiscoverAwardsTriptych` 的无框金属质感割裂。
2. **数据完全静态，每天打开一模一样**：`GET /api/discover` 未接入首页已验证的 `curatedDay` + `seed` 按日确定性轮换机制；Spotlight、8 组主题、12 家厂牌与 12 位导演全部按固定规则排死，而本地 SQLite 中已沉淀的 `media_vibe_tags`、`media_credits`、`media_awards`、`release_date` 与 `user_states` 未被充分激活。
3. **交互单薄，沦为静态传送门**：除顶部轮播和顶部大类隐藏胶囊外，页内几乎没有探索交互；点击绝大多数主题、厂牌或年代卡均直接跳回普通 `/catalog` 2:3 海报墙，缺少策展专题应有的叙事纵深。

**本次升级目标**：将 `/discover` 从“静态分类导航页”升级为 **「每日影院策展期刊（Curated Journal）」**——全页对齐三大奖项的无框暗黑影院美学，引入按日轮换与一键「换一期」动态引擎，增加页内交互舞台（厂牌放映厅、年代胶片光轨、黄金搭档），并落地专属「策展专刊页（编年史时间轴 / 海报墙）」。

---

## 1.5 定稿决策与执行硬性护栏

### 三项已定稿决策
1. **厂牌条末尾「全部厂牌」交互**：页内弹出无框暗玻璃厂牌索引抽屉（PC 右侧 Portal 抽屉 / H5 `vaul` 无边线底部抽屉），由 `/api/discover` 返回轻量 `allStudios` 列表支撑（支持搜索、收录部数与均分排序，点击切换舞台或跳转 `/catalog?studio=...&sort=rating`）。
2. **黄金搭档点击交互**：PC 端点击卡片直达专属专刊页 `/discover/collection/duo-{dirId}-{actorId}`（默认编年史时间轴视图）；移动端 H5 先呼出无边线全出血 `vaul` 底部抽屉快速预览合作清单，底部附「进入合作编年史 →」直达专刊页。
3. **推进方式**：按 `A1 → A2 → B1 → B2` 四个里程碑连续自治推进，每完成一步自动跑 E2E 自检、回写本文档第 8 节进度表并提交一次本地原子 `git commit`（不主动 `git push`）。在 `A1` 中顺手将 `apps/server/src/services/awards-showcase.ts` 第 395 行旧文案 `"影剧双线群雄逐鹿"` 改为自然编辑口吻（如 `` `影剧双线并进 · ${overlapCount} 部赢家同年获奥斯卡` ``）。

### 零 TMDB 抓取硬性护栏（红线）
- 未经用户明确许可，**严禁**发起任何 TMDB API 请求（禁止调用 `/api/admin/sync`、`/api/admin/expand`、`/api/admin/awards/sync` 或任何外部元数据拉取）。
- **严禁**在不设 `READ_ONLY_MODE=true` 的情况下直接启动 `apps/server/dist/index.js` 连接 PC 真实 `data/` 目录（`index.ts` 启动 45 秒后会检测 `tmdbApiKey` 并自动触发 `runDailySync` / `startExpandLibrary`）。
- 使用 PC 真实 `data/cinebox.db` 跑前端 / 浏览器 E2E 走查时，必须使用 `READ_ONLY_MODE=true PORT=3458 node apps/server/dist/index.js` 启动单端口只读服务（零后台队列、零定时任务、零 TMDB 请求、零数据库写入），走查完成后务必关闭临时进程。
- 验证非只读模式（`watchedCount` / `userState`）一律在 `apps/server/test/discover.test.ts` 的临时隔离 SQLite 库（无 TMDB Key）中进行。

### 去 AI 味文案红线
- 全页中文与英文文案保持克制、自然的影视资料馆编辑口吻（类似 MUBI / Criterion），严禁堆砌四字成语与 AI 套话。
- 禁用词示例：`群雄逐鹿`、`百年回响`、`视听盛宴`、`震撼人心`、`沉浸式体验`、`光影交织`、`打破边界`、`灵魂共鸣`、`莱卡环刻表盘`、`光轨巡礼`。
- 标题和副标题只陈述真实事实（年份、部数、均分、题材、出品方、获奖事实），例如：`1 月首映的影史高分作品`、`奥斯卡与金球奖双料得主`、`{dir} 与 {actor} 的 {count} 部合作作品`。

### 性能与交互丝滑红线
- 服务端在 `migrations.ts` 加建 `idx_credits_role_media` 幂等索引，保证本地 4,801 部规模下 `GET /api/discover` 总耗时 **`< 100ms`**。
- 前端长列表与卡片**零实时 `backdrop-filter`**、**零 `border` / `ring-1`**（统一无框暗面 `#0B0C10` / `#13151B` + 克制双层 `box-shadow` + 悬停 `-translate-y-1`，禁外层 `scale` 与内图双重分数缩放）。
- 所有底部叠字 16:9 / 16:10 / 3:4 卡片底图外层必须包裹 `.cinema-scrim-mask` 或 `.cinema-scrim-mask-tall` + `bottom-[1px]`，防止 Skia 圆角亮弧漏光；旋转微缩海报加 `[outline:1px_solid_transparent]` + 轻量 `<img>`。
- 全页 5 组互斥切换（厂牌切换条、年代底线光轨、人物志分段器、专刊页视图切换、H5 首屏底线切幕条）统一 `<LayoutGroup>` 隔离 + 全局唯一 `layoutId` + `TAB_SPRING`，按钮内文字层 `relative z-10`；含 `layoutId` 的容器**严禁**套 `.discover-section-cv`（`content-visibility: auto`）。
- PC 顶部控件必须避让 64px 固定导航（`pt-20 md:pt-24`）。
- 移动端 `vaul` 抽屉严格对标 `OscarFilmDossierDrawer.tsx`：`Drawer.Overlay z-[90]` / `Drawer.Content z-[91]`、**严禁单边 `border-t`**、`rounded-t-3xl isolate overflow-hidden bg-[#0E1015] shadow-[0_-18px_52px_rgba(0,0,0,0.86)] [transform:translateZ(0)]`、顶部剧照全出血 + `bottom-1` + `maskImage` 底部透明渐隐防 1px 亮缝、拖拽把手 `pointer-events-none` 悬浮顶层、**严禁在打开态动态切换 `modal` 属性**（用 `dismissible={!trailerItem}` + 4 个 outside/Escape 守卫让位上层弹窗）。
- 字号底线 **`>= 13px`**（极次要角标允许 `12px`，清零旧版 `text-[10px]` / `text-[11px]`），保留 `id="discover-masters"` 与 `?focus=masters` 自动滚动逻辑以兼容 `/people` 重定向。

---

## 2. 视觉参考稿与落地修正红线

设计参考图位于 `docs/design/discover-redesign/`：

| 序号 | 文件 | 覆盖范围 |
| --- | --- | --- |
| 01 | `./design/discover-redesign/01-pc-upper-hero-bento.jpg` | PC 上半屏：每日头条 Hero + 非对称 Bento 今日策展片单 |
| 02 | `./design/discover-redesign/02-pc-lower-studio-era-duos.jpg` | PC 下半屏：厂牌放映厅舞台 + 影史年代胶片光轨 + 银幕造梦者（黄金搭档） |
| 03 | `./design/discover-redesign/03-pc-collection-chronicle.jpg` | PC 专属页：策展专刊详情页（`/discover/collection/:slug`）编年史时间轴视图 |
| 04 | `./design/discover-redesign/04-mobile-h5-hero-drawer.jpg` | 移动端 H5（390×844）：全出血首屏 + `vaul` 无边线全出血底部抽屉 |

![PC端上半屏-每日头条与今日策展Bento](./design/discover-redesign/01-pc-upper-hero-bento.jpg)
![PC端下半屏-厂牌舞台年代光轨与黄金搭档](./design/discover-redesign/02-pc-lower-studio-era-duos.jpg)
![策展专刊页-编年史时间轴](./design/discover-redesign/03-pc-collection-chronicle.jpg)
![移动端H5-首屏与底部抽屉](./design/discover-redesign/04-mobile-h5-hero-drawer.jpg)

### 落地编码必须执行的红线修正
- **严禁卡片描边**：概念图局部偶发的极细浅灰卡片边线（图 01 的 Bento 5 张卡、图 02 的 3 张黄金搭档宽卡）在真实 CSS 中必须彻底去除，统一采用无框暗面（`#0B0C10` / `#13151B`）+ 克制双层 `box-shadow` + 悬停 `-translate-y-1`（禁止外层 `scale` 与内图双重分数缩放）。
- **底部渐隐防亮弧**：图 01 右侧 4 张 Bento 卡与图 03 编年史时间轴内所有底部叠字 16:9 剧照，底图外层必须包裹 `.cinema-scrim-mask` + `bottom-[1px]`；3:4 竖版卡片包裹 `.cinema-scrim-mask-tall` + `bottom-[1px]`，确保圆角弧线前 `alpha` 归零。图 01 左侧主卡 3 张扇形微倾海报加 `[outline:1px_solid_transparent]` + 轻量 `<img>`。
- **厂牌舞台边缘融合**：图 02 厂牌舞台内剧照片名放在**图外下方**（无字叠字且天然规避亮弧），舞台上下边缘禁止硬横切线，须使用上下平滑 `maskImage` + `clampAmbientColor()` 径向环境光自然融入 `#0B0C10`。
- **移动端抽屉去黑条**：图 04 右图顶部在剧照上方留出黑条且露出了底层页面标题，落地时必须全出血剧照贴合 `rounded-t-3xl` 顶边，`Overlay z-[90] / Content z-[91]` 完整覆盖顶底栏。
- **字体与字号底线**：数字与英文统一 `Outfit`（`tabular-nums`，`font-extralight` / `font-light` 用于大号锚点数字，在 `/discover` 与专刊页按需引入 `@fontsource/outfit`），中文 `Noto Sans SC`；正文、标签、副标题、评分与统计一律 `>= 13px`（`text-[13px]` / `text-sm`），仅极次要角标允许 `12px`（`text-xs`）。
- **三大奖项位置保留**：PC 与 H5 页面中，现有的 `DiscoverAwardsTriptych`（颁奖季殿堂）保留在「今日头条 Hero」与「今日策展片单」之间，作为全页视觉锚点。

---

## 3. 信息架构与 6 大模块设计（PC + H5）

### 3.1 首屏：每日头条策展（`DiscoverDailyHero`）
- **视觉与排版**：全出血无断层暗幕剧照，底部平滑融入 `#0B0C10`。取消旧版右侧带 `border-white/20` 的 3 张斜切海报，改为右侧极简竖排编号切幕目录（`01 / 02 / 03`），激活项配细白横线指示器；右上角（`pt-20 md:pt-24` 安全区内）展示轻量化期号 `ISSUE · YYYY.MM.DD` 与「换一期」无框胶囊按钮（触发随机 `seed` 重新请求 `/api/discover`，自定义种子时显示「恢复今日」）。
- **内容编排**：每日按确定性种子生成 3 组异构头条（例如：`01` 今日精选动态专题、`02` 今日焦点厂牌或大师导演、`03` 高分冷门遗珠或当月影史纪念），保证封面视觉与主题多样化。
- **移动端 H5**：延续三大奖项验证过的 `min-h-[calc(100dvh-104px)]`（或紧凑 `74svh`）全出血无字剧照铺底，底部使用无框极简细线切幕指示器（`01 / 02 / 03`，`layoutId` 缓移），右上角仅保留精简日期与刷新图标。

### 3.2 颁奖季殿堂（`DiscoverAwardsTriptych`）
- 保留现有三联巨幕典藏廊的视觉与动效。
- 轻量增强：非 `READ_ONLY_MODE` 下，可在卡片或副标题低调展示 `watchedCount`（已看 N 部获奖作），增强私人片库归属感；`READ_ONLY_MODE=true` 时完全省略。

### 3.3 今日策展片单（`DiscoverBentoGrid`）
- **布局重构**：废弃原有的 8 格均分网格与顶部的 6 个区块显示/隐藏胶囊，改为 PC 端 **1 主 4 辅（2 列跨行大主卡 + 右侧 2×2 四张 16:9 精选卡）** 的非对称杂志格；移动端采用 Embla 横向自由滑动。
- **内容机制**：混合「常驻核心（如 `8.0+ 影史殿堂` 或 `高分口碑神剧榜`）」与「每日动态轮换 3–4 席」（AI 氛围聚簇或类型/地区/时长替补切片、高分冷门遗珠、当月影史纪念、三大奖交叉切片）。
- **交互**：点击进入专属策展专刊页 `/discover/collection/:slug`（Phase A 阶段若专刊页尚未上线，暂回退 `catalogFallbackUrl`，Phase B 统一切至专刊页）。

### 3.4 厂牌放映厅（`DiscoverStudioStage`）
- **交互形态**：替代原本平铺的 12 张厂牌卡片，改为**页内可逛的交互舞台**。
  - 上排：无框水平厂牌切换条（每日按权重轮换展示 6–8 家代表厂牌，如 `A24` / `HBO` / `Studio Ghibli` / `Syncopy` / `Apple TV+` / `Pixar`，带 `TAB_SPRING` 纯白弹簧滑块；末尾提供「全部厂牌」触发无框厂牌索引抽屉，由 `allStudios` 支撑）。
  - 下方舞台：全出血暗调展示面（上下平滑渐隐，无硬横切线），随选中厂牌的 `dominantColor`（经 `clampAmbientColor()` 处理）呈现极克制的局部径向环境光；左侧展示厂牌名、中英文定调、收录部数、均分及「查看全部 N 部作品 →」入口；右侧直接横滑展示该厂牌的 **4–5 部代表作 16:9 剧照卡**（片名置于图外下方，点击直达 `/media/:id`）。
- **移动端 H5**：顶部横滑厂牌胶囊，下方紧凑厂牌摘要 + Embla 横滑 16:9 剧照片带。

### 3.5 影史年代胶片光轨（`DiscoverEraRail`）
- **交互形态**：替代原有的 6 张静态年代卡。
  - 上排：横向年代光轨（`Pre-1990` / `1990s` / `2000s` / `2010s` / `2020s` / `2024+`），使用 `Outfit` 极细大字号等宽数字 + `layoutId` 底部细白光条缓移；标题栏右侧附「进入 {选中年代} 编年史 →」直达 `/discover/collection/era-{key}`。
  - 下排：选中任意年代后，即时在当前页切换展示该年代的 **4 部高分巅峰 16:9 剧照切片**（默认按口碑取代表作并结合当日种子保留适度新鲜感）。

### 3.6 银幕造梦者：人物志聚合区（`DiscoverPeopleHub`）
- 保留 `id="discover-masters"` 与 `?focus=masters` 自动滚动逻辑。
- 将旧版割裂的「大师导演志」与「高产银幕面孔」合并为统一的人物志模块，顶部通过无框弹簧分段器切换 **`大师导演` / `黄金搭档` / `银幕常客`**：
  - **大师导演**：每日按权重（作品数 + 均分 + 日种子扰动）轮换精选 6 位导演，彻底移除头像 `border-white/15`，采用无框 3:4 肖像 + 剧照渐隐底幕，代表作标题做成可直达 `/media/:id` 的轻量入口，整体卡片点击进 `/people/:id`。
  - **黄金搭档**：基于本地 `media_credits` 实时计算多次合作的「导演 × 主演」组合（合作 `>= 2` 部，同导演/同演员软去重），每张无框宽卡展示极细大号合作部数（如 `06`）、双人并列无框肖像、双人姓名与合作代表作。**PC 端点击直达 `/discover/collection/duo-{dirId}-{actorId}`**，**移动端点击呼出无边线全出血剧照 `vaul` 底部抽屉**（预览清单并附「进入合作编年史 →」直达专刊页）。
  - **银幕常客**：保留 3:4 竖版无框肖像横滑条（`object-cover object-top`），同样按日种子做权重微调轮换。

---

## 4. 动态策展引擎（SQLite 实测与真实数据驱动）

> 本地 `data/cinebox.db` 实测基线：`media_items` 4,801 行、`media_genres` 11,067 行、`media_credits` 62,008 行、`media_awards` 19,929 行、`people` 34,809 行、`media_vibe_tags` **0 行**（`vibe_tags_json` 非空 0 / `refined_at` 非空 0）。

### 4.1 按日确定性轮换与现有接线同步
- 直接复用 `apps/server/src/services/tonight-picker.ts` 的 `resolveCuratedDay()` / `fnv1a01()`，并将 `home-curator.ts` 的 `sanitizeSeed()` 抽为共享导出供两端复用。
- `apps/server/src/app.ts` 当前调用 `createDiscoverRoutes(db)` 未传 `configManager`，须改为 `createDiscoverRoutes(db, configManager)` 以控制 `readOnly` 下省略 `watchedCount` / `userState`。
- `apps/web/src/components/Layout.tsx` 顶栏悬停预加载目前写死 `queryKey: ['discover']`，须同步升级为 `['discover', day, '']` + `api.getDiscover({ day })`，否则预加载缓存 100% 未命中。
- 同一次响应内维护 `usedBackdrops: Set<string>`，保证首屏 Hero、Bento、厂牌与年代卡片的封面剧照不重复撞车。

### 4.2 六类动态策展生成器与实测兜底规则
所有生成器严格基于现有 SQLite 表与索引计算，**不伪造任何文案、评分或标签**；主页卡片与专刊页必须共用同一套断言函数，确保部数与内容完全一致：

| 生成器 | 数据源与本地实测 | 性能 / 索引 | 核心规则与边界兜底 | Slug 规范 |
| --- | --- | --- | --- | --- |
| **常青殿堂** | `media_items`（4,801 行）+ `media_genres`（11,067 行） | 全量拉取 **18.7 ms**，无须新索引 | 补查 `release_date` 与 `runtime_minutes` 即可在内存完成切片。 | `hall-of-fame`、`prestige-tv`、`region-chinese`、`region-jp`、`region-europe` |
| **AI 氛围聚簇（含替补池）** | `media_vibe_tags` **实测 0 行** | 走覆盖索引 `idx_vibe_tag_media` | 优先查询 `HAVING COUNT(*) >= 6` 的规范化 AI 氛围标签（按日种子抽取 2 个）；**当有效标签不足 2 席时**，自动从真实类型/地区/时长切片池（`genre-scifi`、`genre-crime`、`genre-animation`、`genre-documentary`、`region-chinese`、`region-jp`、`region-europe`、`runtime-short` `< 100min`、`runtime-epic` `>= 150min`）按 `day + seed` 确定性补齐，保证 Bento 永不缺席。 | `vibe-{tag}`（替补：`genre-{key}`、`region-{key}`、`runtime-short`、`runtime-epic`） |
| **高分冷门遗珠** | `rating >= 7.8` 共 1,548 部；`vote_count` `P25=228 / P40=520 / P50=797 / P75=2410`；`<=P40 & >=20` 命中 **129 部** | 内存过滤 `< 1 ms` | 统一谓词：`effective_rating >= 7.8`、`vote_count >= 20` 且 `vote_count <= Math.min(600, p40)`、`COALESCE(source_tag, '') != 'trending'`；当库总条目 `< 60`（如 demo 模式）时自动放宽为 `vote_count >= 1` 且 `rating >= 7.2` 兜底。 | `hidden-gems` |
| **影史当月纪念** | 每月 `age >= 5y` 且 `rating >= 7.5` 命中 **113–252 部**，无空月 | 主页内存过滤；专刊单表扫 `< 5 ms` | 基准年动态取 `Number(curatedDay.slice(0, 4)) - 5`；副标题陈述真实月份与高分统计，禁用“百年回响”等虚构表述。 | `anniversary-{MM}` |
| **三大奖项交叉** | 奥斯卡×金球 **230 部**；艾美×金球 **138 部**；`>=3` 提名 0 胜无冕遗珠 **417 部** | 走 `idx_media_awards_tmdb_type`，3 组共 **32.8 ms** | 强制 `a.tmdb_id IS NOT NULL AND a.tmdb_id = m.tmdb_id AND a.media_type = m.media_type` 防影剧撞 ID；剧集交叉与电影交叉共同纳入轮换池。 | `awards-crossover-oscar-globe`、`awards-crossover-emmy-globe`、`awards-acclaimed-nominees` |
| **黄金搭档图谱** | `>=2` 部合作 **868 对**（`>=3` 部 166 对，双头像 853 对） | 无索引 **83.3 ms**（扫 6.2 万行 + 双 TEMP B-TREE）→ 建索引后预计 `< 10 ms` | 在 `migrations.ts` 增加幂等索引 `idx_credits_role_media ON media_credits(role_type, media_id, display_order, person_id)`；筛选 `d.role_type = 'director'` × `a.role_type = 'cast' AND a.display_order <= 5 AND a.person_id != d.person_id`，合作 `>= 2` 部；优先双方 `profile_path IS NOT NULL` 且含剧照；**软去重**：展示列表内同导演最多 1 席、同演员最多 1 席（池不足再放宽至 2 席）。 | `duo-{directorId}-{actorId}` |

### 4.3 厂牌归一化与私人模式联动
- **厂牌归一化**：聚合 `studios_json` 时合并 `Apple TV` → `Apple TV+`，避免厂牌放映厅顶条重复。舞台区 `studios` 返回 8 家带 `featuredWorks`（4–5 部）的代表厂牌，另返回轻量 `allStudios` 全量清单（供「全部厂牌」抽屉使用）。
- **私人模式联动**：非 `READ_ONLY_MODE` 时，批量查询 `user_states WHERE status = 'watched'` 生成 `watchedIdSet`，为每个专题与 `awardsShowcase` 计算 `watchedCount`；只读模式下完全省略该字段。

---

## 5. 共享 DTO 与 REST API 契约

### 5.1 扩展 `packages/shared/src/types.ts`
保持现有 `DiscoverPayload` 字段向后兼容（注意卡片类型名为 `MediaCard`，非 `MediaCardItem`）：

```ts
export type DiscoverCollectionKind =
  | 'evergreen'
  | 'vibe'
  | 'slice'
  | 'hidden_gem'
  | 'anniversary'
  | 'awards_cross';

export interface DiscoverMediaPreview {
  id: number;
  mediaType: MediaType;
  titleZh: string | null;
  titleOriginal: string;
  releaseYear: number | null;
  rating: number | null;
  backdropUrl: string | null;
  posterUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
}

export interface DiscoverStudioSummary {
  name: string;
  taglineZh: string | null;
  taglineEn: string | null;
  count: number;
  avgRating: number | null;
}

export interface DiscoverDuoCard {
  id: string; // e.g. "duo-1537-1540"
  director: { id: number; nameZh: string | null; nameOriginal: string; profileUrl: string | null };
  actor: { id: number; nameZh: string | null; nameOriginal: string; profileUrl: string | null };
  worksCount: number;
  avgRating: number | null;
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  works: DiscoverMediaPreview[];
}

export interface DiscoverCollectionDetail {
  slug: string;
  kind: DiscoverCollectionKind | 'era' | 'duo';
  kickerZh: string;
  kickerEn: string;
  titleZh: string;
  titleEn: string;
  descriptionZh: string;
  descriptionEn: string;
  defaultView: 'timeline' | 'wall';
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  catalogFallbackUrl: string | null;
  duo?: {
    director: DiscoverDuoCard['director'];
    actor: DiscoverDuoCard['actor'];
  };
  stats: {
    totalCount: number;
    avgRating: number | null;
    yearRange: [number, number] | null;
    watchedCount?: number;
  };
  items: MediaCard[];
}

// AwardShowcaseEntry 新增可选字段：
// watchedCount?: number;

// DiscoverCollectionCard 新增可选字段：
// slug: string;
// subtitleZh?: string | null;
// subtitleEn?: string | null;
// watchedCount?: number;
// isFeatured?: boolean;
// kind?: DiscoverCollectionKind;
// catalogFallbackUrl?: string | null;

// DiscoverStudioCard 新增：
// featuredWorks: DiscoverMediaPreview[];

// DiscoverEraCard 新增：
// featuredWorks: DiscoverMediaPreview[];

// DiscoverPayload 新增：
// curatedDay: string;
// seed: string;
// isCustomSeed: boolean;
// allStudios: DiscoverStudioSummary[];
// duos: DiscoverDuoCard[];
```

### 5.2 REST API 端点
1. **`GET /api/discover?day=YYYY-MM-DD&seed=...`**
   - 返回 `DiscoverPayload`；`day` 经 `resolveCuratedDay` 校验（UTC ±1 天），`seed` 经 `sanitizeSeed` 校验。
2. **`GET /api/discover/collections/:slug`**
   - 支持解析的全部 `slug` 前缀：
     - `hall-of-fame`、`prestige-tv`、`hidden-gems`
     - `anniversary-{MM}`（`01`–`12`）
     - `vibe-{tag}`
     - `genre-{key}`、`region-{key}`（`chinese` / `jp` / `europe` 等）
     - `runtime-short`（`< 100min`）、`runtime-epic`（`>= 150min`）
     - `era-{key}`（`pre1990` / `1990s` / `2000s` / `2010s` / `2020s` / `2025`）
     - `awards-crossover-oscar-globe`、`awards-crossover-emmy-globe`、`awards-acclaimed-nominees`
     - `duo-{directorId}-{actorId}`
   - 返回 `DiscoverCollectionDetail`（统一走 `hydrateMediaCards()` 补齐评分/流媒体/个人状态；`READ_ONLY_MODE=true` 下省略 `watchedCount` 与 `userState`）；非法或不存在的 `slug` 返回 `404`。
   - `defaultView`：`era-*`、`hall-of-fame`、`anniversary-*`、`duo-*` 默认 `'timeline'`，其余默认 `'wall'`。

---

## 6. 前端与后端文件拆分建议

```text
apps/server/src/
├── db/migrations.ts                      # 新增 idx_credits_role_media 幂等索引
├── services/
│   ├── discover-curator.ts               # 新增：确定性种子、6 类生成器、黄金搭档、专刊解析（共享谓词）
│   ├── awards-showcase.ts                # 微调：支持可选 watchedCount + 清理「群雄逐鹿」旧文案
│   └── home-curator.ts / tonight-picker.ts # 导出 sanitizeSeed 供 discover-curator 复用
├── routes/discover.ts                    # 精简为路由装配：GET /discover 与 GET /discover/collections/:slug
├── app.ts                                # 改为 createDiscoverRoutes(db, configManager)
└── test/discover.test.ts                 # 新增：100% 自包含临时 SQLite 夹具集成测试

apps/web/src/
├── App.tsx                               # 注册 /discover/collection/:slug 懒加载路由
├── lib/api.ts                            # getDiscover({ day, seed }) 与 getDiscoverCollection(slug)
├── components/Layout.tsx                 # 同步升级顶栏悬停预加载 queryKey: ['discover', day, '']
├── pages/
│   ├── DetailPage.tsx                    # findCachedMediaCard 补入 ['discover-collection'] 命中
│   ├── DiscoverPage.tsx                  # 策展期刊主页面（编排 6 大章节 + day/seed 状态）
│   └── DiscoverCollectionPage.tsx        # 新增：专属策展专刊页（React.lazy）
└── components/discover/
    ├── DiscoverAwardsTriptych.tsx        # 已有：三大奖项三联巨幕（微调非只读 watchedCount）
    ├── DiscoverDailyHero.tsx             # 新增：每日头条全出血 Hero + 期号/换一期 + 01/02/03 竖排/底线切幕
    ├── DiscoverBentoGrid.tsx             # 新增：1 主 4 辅非对称今日策展格（H5 自动切 Embla 横滑）
    ├── DiscoverStudioStage.tsx           # 新增：厂牌放映厅舞台 + 16:9 精选剧照片带 + 全部厂牌抽屉
    ├── DiscoverEraRail.tsx               # 新增：影史年代胶片光轨 + 即时展开巅峰剧照切片
    ├── DiscoverPeopleHub.tsx             # 新增：大师导演 / 黄金搭档 / 银幕常客三栏 + H5 vaul 搭档抽屉
    └── CollectionChronicleTimeline.tsx   # 新增：专刊页纵向编年史时间轴（Outfit 大年份锚点 + 1px 细竖线 + 16:9 剧照行）
```

---

## 7. 分阶段实施里程碑与每步 E2E 自检门禁

> **每步铁律**：完成一个里程碑 → 执行对应自动化检查 / 浏览器 E2E → 修复闭环 → 更新第 8 节进度表 → 本地 `git commit`（不主动 `git push`）→ 自动进入下一步。

### Milestone A1：后端动态引擎 + 共享契约 + 索引迁移
- **改动范围**：`packages/shared/src/types.ts`、`apps/server/src/db/migrations.ts`、`apps/server/src/services/home-curator.ts`（导出 `sanitizeSeed`）、`apps/server/src/services/awards-showcase.ts`（可选 `watchedCount` + 清理「群雄逐鹿」）、新建 `apps/server/src/services/discover-curator.ts`、`apps/server/src/routes/discover.ts`、`apps/server/src/app.ts`、新建 `apps/server/test/discover.test.ts`。
- **自检门禁**：
  1. `pnpm typecheck && pnpm test` 全通过（`discover.test.ts` 使用 100% 临时隔离 SQLite 库，覆盖：`day`/`seed` 确定性轮换、`vibe` 空表替补切片、冷门遗珠小库/大库双口径、当月纪念动态年份、奖项交叉防撞 ID、黄金搭档软去重、`Apple TV` 归一化、`allStudios`、`READ_ONLY_MODE` 隐藏 `watchedCount` 与非只读返回 `watchedCount`）；
  2. 只读挂载 PC 真实 `data/cinebox.db`（`{ readOnly: true }`）跑一次性基准脚本验证 `GET /api/discover` 耗时 **`< 100ms`**、零报错、`usedBackdrops` 跨区无撞图、无 AI 套话（注意：此步骤不创建持久化写入，也不调用 TMDB）。

### Milestone A2：`/discover` 主页重塑 + 5 新组件 + H5 搭档抽屉
- **改动范围**：`apps/web/src/lib/api.ts`、`apps/web/src/components/Layout.tsx`、`apps/web/src/components/discover/DiscoverAwardsTriptych.tsx`、新建 `DiscoverDailyHero.tsx`、`DiscoverBentoGrid.tsx`、`DiscoverStudioStage.tsx`（含「全部厂牌」无框抽屉）、`DiscoverEraRail.tsx`、`DiscoverPeopleHub.tsx`（含 H5 `vaul` 无边线全出血搭档抽屉）、重构 `apps/web/src/pages/DiscoverPage.tsx`（Phase A 阶段专刊入口暂回退 `catalogFallbackUrl`，Phase B 统一切到专刊页）。
- **自检门禁**：
  1. `pnpm typecheck && pnpm test && pnpm build` 全通过；
  2. 以 **`READ_ONLY_MODE=true PORT=3458 node apps/server/dist/index.js`** 启动只读单端口服务；
  3. 使用内置 `browser` 子代理在 **PC (`1440×900`)** 与 **H5 (`390×844`)** 执行端到端视觉与交互检查：0 console error、0 破图、顶部避让 64px 导航、「换一期 / 恢复今日」切换流畅、厂牌舞台切换与「全部厂牌」抽屉开关、年代光轨切换、人物志三栏切换、H5 黄金搭档无边线全出血 `vaul` 抽屉（无顶部黑条/无单边 `border-t`/无 1px 亮缝/完整遮盖底栏）、无卡片描边与 Skia 圆角亮弧、`?focus=masters` 自动滚动有效；
  4. **验收完毕务必关闭 `PORT=3458` 临时服务进程**。

### Milestone B1：后端专刊详情接口 `GET /api/discover/collections/:slug`
- **改动范围**：`packages/shared/src/types.ts`（`DiscoverCollectionDetail`）、`apps/server/src/services/discover-curator.ts`（复用 A1 断言函数实现 `resolveDiscoverCollection` + `hydrateMediaCards()`）、`apps/server/src/routes/discover.ts`、扩充 `apps/server/test/discover.test.ts`。
- **自检门禁**：
  1. `pnpm typecheck && pnpm test` 全通过（覆盖全部 14 种 slug 类型、默认视图 `'timeline' | 'wall'`、部数与主页 `DiscoverCollectionCard.count` 严格一致、非法/空 slug 返回 404、`READ_ONLY_MODE` 隐藏私人状态字段）。

### Milestone B2：专刊页 + 编年史时间轴 + 全链路终验
- **改动范围**：`apps/web/src/lib/api.ts`、`apps/web/src/App.tsx`（`React.lazy` 注册 `/discover/collection/:slug`）、`apps/web/src/pages/DetailPage.tsx`（`findCachedMediaCard` 补入 `['discover-collection']`）、新建 `apps/web/src/pages/DiscoverCollectionPage.tsx` 与 `apps/web/src/components/discover/CollectionChronicleTimeline.tsx`（PC 左侧年份锚点 + 4 列 `.cinema-scrim-mask` 16:9 剧照 + `content-visibility: auto`；H5 行内年份锚点横条 + 单列/横滑；海报墙复用 `MediaCardPoster`），并打通 `DiscoverDailyHero`、`DiscoverBentoGrid`、`DiscoverEraRail`、`DiscoverPeopleHub` 与 H5 搭档抽屉至专刊页的跳转。
- **自检门禁**：
  1. `pnpm typecheck && pnpm test && pnpm build` 全通过；
  2. 以 **`READ_ONLY_MODE=true PORT=3458 node apps/server/dist/index.js`** 启动只读单端口服务；
  3. 使用 `browser` 子代理执行全链路 **PC (`1440×900`)** + **H5 (`390×844`)** E2E：从 `/discover` 各入口（Hero / Bento / 年代 / 黄金搭档 / H5 抽屉）进入专刊页、验证编年史时间轴 ↔ 海报墙 `TAB_SPRING` 切换、年份锚点与 `.cinema-scrim-mask` 零亮弧、进 `/media/:id` 详情页再返回、非法 slug 404 优雅空态、0 console error / 0 破图；
  4. 额外验证小库/demo 模式（`POST /api/admin/seed-demo` 临时目录，零 TMDB 请求）不崩溃；
  5. **验收完毕务必关闭所有临时后台进程**。

---

## 8. 跨机无缝接力指南与实时进度表（PC → Mac）

### 实时进度表（每完成一个里程碑必须回写并本地 commit）

| 里程碑 | 内容 | 状态 | Commit | 验收摘要 |
| --- | --- | --- | --- | --- |
| **A1** | 后端动态引擎 + 共享 DTO + `idx_credits_role_media` 索引 + 清理旧文案 | 已完成 | `28b7034` | 43/43 测试通过；4,801 部库+索引实测 warm 85.48ms（<100ms）、22/22 零撞图、94KB、零 AI 套话 |
| **A2** | `/discover` 主页重塑 + 5 新组件 + 全部厂牌抽屉 + H5 `vaul` 搭档抽屉 | 已完成 | `09f3e0f` | PC 1440×900 & H5 390×844 走查通过（0 error/0 破图/零描边/零亮弧/H5 抽屉全出血无缝）；补上 `sortCanonical()` 贝叶斯经典排序与导演卡右侧遮罩对比度 |
| **B1** | 后端专刊详情接口 `GET /api/discover/collections/:slug` | 已完成 | `c785345` | 44/44 测试通过（覆盖全部 14 类 slug、部数 1:1 一致、404 校验、`readOnly` 隐藏状态与 `userState`）；实测 31–69ms，时间轴截断仍均匀覆盖全年代 |
| **B2** | 专刊页 `DiscoverCollectionPage` + 编年史时间轴 + 全链路终验 | 已完成 | 本提交 | PC 1440×900 / H5 390×844 / 18 部 demo 隔离库全链路走查通过（0 error/0 破图/时间轴↔6 列或 3 列海报墙切换/404 空态/返回缓存/零亮弧），临时进程已关闭 |

### Mac 拉取接力指引
1. **PC 切换前**：确认本表最新状态已提交本地 git，按需由用户执行 `git push` 推送至远端。
2. **Mac 接力初始化**：
   ```bash
   git pull && pnpm install
   ```
   打开新会话后，让 Agent 先读 `AGENTS.md` 与 `docs/DISCOVER_REDESIGN_SPEC.md` 第 7–8 节，即可直接从进度表中下一个未完成里程碑无缝继续。
3. **Mac 无 PC 本地数据库时的开发与测试方式**：
   - `pnpm test` **100% 使用自包含临时 SQLite 夹具库**，无需任何本地数据库或 TMDB Key；
   - 若需在 Mac 本地预览 UI（零 TMDB 请求），可用临时目录启动服务并调用 `POST /api/admin/seed-demo` 生成 18 部纯本地 WebP 演示数据；
   - 若需完整 4,801 部真实库体验，仅需将 PC 的 `data/cinebox.db`（及可选 `data/media/`）复制到 Mac `data/`，并以 `READ_ONLY_MODE=true pnpm start` 启动只读模式。
4. **跨平台命令提示**：
   - macOS（`zsh`）直接执行：`pnpm typecheck && pnpm test && pnpm build`；
   - Windows（外层 PowerShell 5.1）一律经 `pwsh -NoProfile -Command '...'` 包装执行。
