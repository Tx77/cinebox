# Cinebox 首页升级设计方案（Today's Screening Room）

> 文档状态：已实施上线（Phase 1–4 全部落地，并完成无边框丝滑动效、头图无缝底边渐隐与极简 `CinemaLoader` 打磨）
> 目标：记录 Cinebox 首页「Today's Screening Room」升级的完整设计与实施蓝图。
> 基准数据参考（撰写时本地库实测）：共 `637` 部影片（`100%` 含高清横图 `backdrop_path` 与主色调 `dominant_color`，`337` 部含中文 `tagline_zh`，`632` 部含时长，`258` 部非英语，`367` 部 `effective_rating >= 8.0`，`155` 部 `<= 2000` 年，`73` 部 12 月上映，`560` 部含官方 `Trailer/Teaser` 视频，`428` 部含带头像导演）。

---

## 1. 背景定位与频道边界

### 1.1 三大主频道职责边界

为了避免首页滑向“第二个片库”或“迷你专题页”，明确三大浏览入口的差异化定位：

| 频道 | 核心隐喻 | 时间属性 | 内容形态与职责 |
| --- | --- | --- | --- |
| **首页 (`/`)** | **今日放映大厅（Live & Ephemeral）** | 强每日新鲜感、随扩库即时反应 | 杂志级节拍、单品聚焦、低门槛交互选片、即刻看预告；**只聚焦具体影片**，不放厂牌墙、导演档案卡或扇形海报视觉 |
| **片库 (`/catalog`)** | **全量检索网格（Tool & Index）** | 静态全量 | `2:3` 海报墙 + 磁吸年份刻度尺 + 多维筛选，承担“精确找片”职责 |
| **专题 (`/discover`)** | **影史长期档案（Evergreen Archive）** | 相对稳定 | Editorial Spotlight 大轮播、8 个固定主题合集、王牌厂牌、大师导演志、年代巡礼、银幕面孔 |

### 1.2 现状痛点与顺带清理的技术债

当前 `apps/server/src/routes/home.ts` 与 `apps/web/src/pages/HomePage.tsx` 存在以下结构性问题：

| 首页区块 | 当前真实算法 | 核心痛点 |
| --- | --- | --- |
| **顶部 Hero（5 部）** | `is_hero_candidate DESC, popularity DESC, COALESCE(rating_imdb, rating_tmdb, 0) DESC LIMIT 5` | 曾入热榜即 `is_hero_candidate = 1`（现有 `252` 部），头部几部超高热度作品断层霸榜，扩库后纹丝不动 |
| **正在热播 · 精选** | `source_tag = 'trending'` 优先，再 `release_year DESC, popularity DESC LIMIT 12` | 永久锁死在当年热度最高的 12 部 |
| **口碑 Top 10** | 贝叶斯加权评分前 10 | 影史神作稳定度极高，长期不变（本就该稳定，保留其权威性） |
| **今日考古 · 经典回顾** | `release_year <= 2023`，按 `rating DESC LIMIT 12` | **名不副实，无任何日期逻辑**，与 Top 10 高度重合 |
| **正在追更 / 因为你喜欢** | 依赖 `user_states`；其中推荐锚点死锁最新 1 部 | 无标记时整行隐藏，首页只剩 Hero + 3 行普通轮播；即使有标记，锚点也长期不动 |

**顺带清理的两处历史技术债**：
1. **未走预计算索引列**：`home.ts` 中评分排序仍使用 `COALESCE(m.rating_imdb, m.rating_tmdb, 0)`，违背 `AGENTS.md` 红线；本次统一改为 `m.effective_rating`。
2. **无效 SQL 查询**：`home.ts` 末尾对 `GENRE_DEFS` 循环执行 **14 次 SQL 查询**填充 `genreCovers`，但 `HomePage.tsx` 完全未使用该字段；本次移除这 14 次查询（DTO 中保留 `genreCovers: {}` 兼容）。

---

## 2. Subagent 红队评审关键收敛结论

在形成本定稿前，已通过独立 Subagent 对 V1 草案完成红队评审，以下 **6 项关键调整**已全部吸纳进本设计：

| # | 评审议题 | V1 草案隐患 | 定稿决策 |
| --- | --- | --- | --- |
| 1 | **模块数量与视觉节奏** | 原设想 9 个区块含 4 个重型双栏大卡（Hero + 选片台 + 每日一部 + 预告放映室），PC 焦点分散、移动端页高拉长至 ~5000px+ | **合并「每日一部」与「今晚看什么」**：将「每日一部 · 编辑部首推」（主创头像 + 真实推荐理由 + 同月/遗珠角标）融合为「今晚看什么 · 影院选片台」的**默认初始态**；整页收敛为 **6 常驻 + 2 条件** 的「大—轻—重—轻—重—轻」节奏 |
| 2 | **小库与去重策略** | `demo-seed.ts` 共 18 部且含 1 部 `skipped`（可用仅 17 部），若跨区块硬去重会掏空后半页 | 采用**「软去重（Soft Dedup Penalty）+ 自动回补」**：上游已出现 `id` 降权优先选未出场影片，候选不足目标数时自动回补；`watching` 与 `top10` 作为强状态/权威榜单不参与被剔除 |
| 3 | **时区与扩库即时感** | 服务端 UTC 切日会导致国内早 8 点才焕新；扩库当天若被日种子锁死，用户感受不到变化 | 前端显式传本地日期 `?day=YYYY-MM-DD`（后端校验在 UTC ±1 天内，缺省按 `Asia/Shanghai`）；Hero 席位 5 对近 72h 新入库施加强加权，并加**冷启动守卫**（仅当近 7 天新增数 `< 全库总数 50%` 时才标「新入片库」）；扩库/导入成功后前端 `invalidateQueries({ queryKey: ['home'] })` |
| 4 | **云端只读 `/media/yt/*` 404 避坑** | `apps/server/src/app.ts` 在 `READ_ONLY_MODE=true && !proxyUrl` 时 `/media/yt/*` 直接返回 `404` | **预告放映室主屏与右侧/底部缩略图严禁使用 `/media/yt/*`**，一律复用已本地缓存的影片 `backdropUrl` |
| 5 | **Hero 预览坞宽度与主色对比度** | 5 张 16:9 预览图在 `768–1180px` 必然与左侧文案撞车；雪景/沙漠等浅色 `dominantColor` 直接铺氛围光会导致白字/银灰字对比度崩溃 | 5 张 16:9 胶片预览坞**仅在 `xl:`（≥ 1280px）显示**，`< xl` 沿用细进度条 + 触摸滑动；`dominantColor` 经 `clampAmbientColor(hex)` 转 HSL 强行钳位 **`L <= 26%`、`S <= 45%`**，严格置于暗渐变遮罩下方，仅用纯 CSS `radial-gradient` |
| 6 | **考古跳转参数与短片阈值** | `YEAR_STOP_MAP` 无 `1980s`（仅有 `pre1990`、`1990s`、`2000s`、`2010_2016` 等）；`catalog.ts` 无 `month` / `hidden_gem` 参数；`demo-seed.ts` 14 部电影最短 `104` 分钟，0 部 ≤ 100 分钟 | 今日考古每个主题的 `catalogUrl` 必须 100% 对齐 `catalog.ts` 现有参数（无法精确跳转的主题回退 `/catalog?section=archaeology&sort=rating` 或置 `null` 隐藏「全部 →」）；「轻松短片」胶囊阈值调整为 **电影 ≤ 115 分钟 / 剧集单集 ≤ 45 分钟** |

---

## 3. 页面信息架构与视觉节奏（6 常驻 + 2 条件）

按自上而下的浏览顺序排列，保持 **大（放映幕）— 轻（横滑）— 重（交互舞台）— 轻（竖版榜单）— 重（放映室）— 轻（考古收尾）** 的呼吸感：

| 顺序 | 区块 | 类型 | 比例 / 形态 | 核心交互与升级点 | `READ_ONLY_MODE` 行为 |
| --- | --- | --- | --- | --- | --- |
| 1 | **Hero 放映幕** | 常驻 | 全宽 `68vh`（`min-h-[500px] max-h-[760px]`，顶部 `pt-20` 安全距） | 5 席位策展眉标；`clampAmbientColor` 径向环境光；简介收紧 `line-clamp-2`；`xl:` 右下角 5 张 `16:9` 胶片预览坞 + `2px` 同步走秒进度条（Hover/触摸定格）+ 键盘 `←/→` 切幕；`< xl` 细进度条 + 触屏滑动 | 正常展示；隐藏 `+` 加入想看按钮 |
| 2 | **正在追更** | 条件 | `16:9` 横滑 | 仅 `watching.length > 0` 时展示；延续现有进度徽章与 `全部 → /lists?tab=watching` | 一般为空则自动隐藏 |
| 3 | **正在热播 · 精选** | 常驻 | `16:9` 横滑 | 从近 3 年高热池按日种子加权洗牌（新入库适度加权）；**标题栏右侧嵌入轻量日期印记** `YYYY.MM.DD · 今日放映单` + **「换一批」**微旋转图标（自定义 seed 时额外提供「还原今日」） | 正常开放「换一批」（纯只读 GET） |
| 4 | **今晚看什么 · 影院选片台**（融合「每日一部」） | 常驻 | **非列表双栏舞台**（`16:9` 剧照 + 信息台） | 默认展示 `tonightInitial`（当日编辑部首推：年份淡水印 + 真实理由 + 最多 3 位主创圆头像 `object-cover object-top` + 多源评分 + 预告/详情/想看闭环）；左侧 4–5 个场景胶囊 + 白色主按钮「换一部」（180ms 胶片换帧动效，传 `exclude` 防连续重复） | 隐藏「从我想看抽」胶囊与 `+` 加入想看按钮，其余场景可自由抽片 |
| 5 | **口碑 Top 10** | 常驻 | `2:3` 竖版描边大数字 | 保留权威贝叶斯加权评分（改用 `effective_rating`），打破连续横图视觉惯性 | 正常展示 |
| 6 | **因为你喜欢《X》** | 条件 | `2:3` 横滑 | 锚点不再死锁最新 1 部，改为从最近 5 部 `watched/watching` 中按日种子轮换，让推荐行常看常新 | 若存在站长记录，文案切换为「延伸片单 · 类似《X》」；无记录则隐藏 |
| 7 | **预告放映室（Trailer Lounge）** | 常驻 | **PC**：左 62% `16:9` 主屏 + 右 38% 5 项清单；**移动**：上 `16:9` 主屏 + 下横滚胶片条 | 点选清单实时切换主屏剧照、剧情摘要与评分；点击主屏直接拉起 `TrailerModal`；展示真实 `videoType`、`language`、片名、年份、评分（**严禁伪造时长**，**严禁 `/media/yt/*`**） | 正常展示与播放预告 |
| 8 | **今日考古 · 每日主题切片** | 常驻 | `16:9` 横滑 | 每日从合规主题池轮换 1 个主题，展示动态标题、真实年份/均分副标题与精准 `catalogUrl` | 正常展示 |

### 3.1 两个低成本高质感“点睛之笔”
1. **Hero 胶片预览坞的「2px 同步走秒进度条」+ 键盘 `←/→`**：在当前激活的 `16:9` 预览卡底边绘制 `h-[2px]` 纯白线性进度条（7.5s 周期，Hover 或触摸暂停时同步定格），焦点在 Hero 时支持键盘左右键切幕。
2. **「今日放映单 · 换一批」日期印记 + 选片台 180ms 胶片换帧**：不单独占用一整行空白，将日期印记嵌于「正在热播」标题栏右侧；选片台切换时仅对 `opacity + scale(0.985 → 1)` 执行 180ms `CINEMA_EASE` 换帧，赋予页面“可玩起来的私人放映厅”质感。

---

## 4. 后端推荐算法与确定性采样规范

### 4.1 确定性 Hash 与三阶段查询（杜绝 `ORDER BY RANDOM()`）

**纯函数伪随机生成器（FNV-1a 32-bit 归一化）**：
- 组合键：`${curatedDay}:${customSeed}:${slotKey}:${mediaId}`
- 输出：`[0, 1)` 确定性浮点数 `fnv1a01(key)`。
- 优势：
  - **抗增删稳定**：扩库新增影片不会因数组下标偏移把整个首页洗乱；
  - **同天稳定**：不传 `seed` 时同天多次刷新顺序一致，传 `seed` 时可即时重排；
  - **零全表随机排序**：不触发 SQLite `ORDER BY RANDOM()`。

**三阶段查询架构**（新建 `apps/server/src/services/home-curator.ts`）：
1. **Stage 1（索引候选池）**：每个区块仅查轻量排序字段（`id, media_type, release_year, release_date, original_language, effective_rating, vote_count, popularity, backdrop_path, created_at, source_tag, is_hero_candidate, user_status`），按索引取 `LIMIT 60~120` 候选池，**不读取 `overview` 等大文本**。
2. **Stage 2（内存确定性打分 + 软去重）**：对候选池计算 `score = baseQualityWeight + jitter * fnv1a01(...)`；若 `mediaId` 已在 `usedIds`（上游区块）中，施加降权惩罚（优先未出场影片，候选不足目标数时按原顺序自动回补）。
3. **Stage 3（一次性批量回表）**：收集最终选中的 ~35–45 个唯一 `id`，一次性 `WHERE m.id IN (...)` + 单次 `hydrateMediaCards(db, rows)` 完成补全（外加 `tonightInitial` 1 次轻量 SQL 查最多 3 位主创头像）。

### 4.2 时区与自定义 Seed 校验规则
- `day` 查询参数：正则校验 `^\d{4}-\d{2}-\d{2}$`，且限制在服务端当前 UTC 日期 `±1` 天范围内（防恶意缓存穿透）；缺省或非法时回退 `Asia/Shanghai` 当日日期（`new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())`）。
- `seed` 查询参数：可选，截断至最大 `32` 字符安全字符串；缺省等于 `day`（此时 `isCustomSeed = false`）。

### 4.3 Hero 5 席位策展分工制与冷启动守卫

所有席位基础条件：`backdrop_path IS NOT NULL AND (u.status IS NULL OR u.status != 'skipped')`，优先避开 `watched`（不足再放宽）。

| 席位 | `slotKey` | 眉标（中 / 英） | 候选条件（`currentYear = Number(curatedDay.slice(0, 4))`） | 降级兜底 |
| --- | --- | --- | --- | --- |
| 1 | `today_feature` | 当日主推 / `TODAY'S FEATURE` | `media_type = 'movie'`，近 3 年，高热度池 + `effective_rating >= 6.8` | 放宽评分 → 任意电影高热池 |
| 2 | `series_spotlight` | 口碑剧集 / `SERIES SPOTLIGHT` | `media_type = 'tv'`，近 4 年 + `effective_rating >= 7.2` | 任意高口碑剧集 → 全局高分未出场 |
| 3 | `archive_rescreen` | 影史重映 / `ARCHIVE RESCREEN` | `release_year <= 2021` + `effective_rating >= 8.0` | `release_year <= 2023` + `effective_rating >= 7.5` |
| 4 | `world_cinema` | 世界电影 / `WORLD CINEMA` | `original_language != 'en'` + `effective_rating >= 7.6` | 任意非英语未出场 → 全局高分未出场 |
| 5 | `fresh_arrival` | 新入片库 / `FRESH ARRIVAL` | 近 72h 新建高分片（如无则近 7 天新入库）或高分 `watchlist` | 兜底高分遗珠 / 全局未出场高分片 |

**冷启动守卫**：
- 统计近 7 天 `created_at` 新增数 `recent7dCount`；仅当 `recent7dCount > 0 && recent7dCount < totalItems * 0.5` 时，席位 5 才标记为 `新入片库 / FRESH ARRIVAL`（防止刚执行 `init` 或 `seed-demo` 全库建在同一天导致误标）。
- 否则席位 5 切换为 `片单雷达 / FROM WATCHLIST`（有想看时）或 `编辑私藏 / EDITOR'S PICK`（按高分遗珠抽选）。

### 4.4 「今晚看什么」场景胶囊与统一选片服务

新建 `apps/server/src/services/tonight-picker.ts`，供 `/api/home`（初始态）、`/api/home/tonight` 与 `/api/lists/random` 共同复用（顺手修复 `/api/lists/random` 连抽撞车，新增可选 `exclude` 参数）。

| `mood` | 胶囊文案（中 / 英） | 筛选条件（排除 `skipped`，`all` 外尽量排除 `exclude`） | 备注 |
| --- | --- | --- | --- |
| `all` | 今日首推 / `Editor's Pick` | 全库 `effective_rating >= 7.6` + 有 `backdrop_path` + 优先有导演头像与中文简介/引语 | 作为 `tonightInitial` 默认展示，融合原「每日一部」定位 |
| `quick` | 轻松短片 / `Quick Watch` | `(media_type = 'movie' AND runtime_minutes BETWEEN 60 AND 115) OR (media_type = 'tv' AND runtime_minutes BETWEEN 15 AND 45)` | 对齐 `demo-seed.ts` 实测最短电影 `104` 分钟；命中 `< 3` 部时自动放宽/隐藏胶囊 |
| `masterpiece` | 8.0+ 闭眼看 / `Acclaimed 8.0+` | `effective_rating >= 8.0 AND vote_count >= (totalItems > 20 ? 150 : 10)` | 稳妥高口碑池 |
| `hidden_gem` | 冷门遗珠 / `Hidden Gems` | `effective_rating >= 7.6 AND vote_count BETWEEN (totalItems > 40 ? 50 : 1) AND 2500` | 挖掘少被首页曝光的佳作 |
| `recent` | 近期新片 / `Recent Picks` | `release_year >= currentYear - 2 AND effective_rating >= 6.8` | 聚焦近年新作 |
| `watchlist` | 从我想看抽 / `From Watchlist` | `u.status = 'watchlist'` | 仅 `!readOnly && watchlistCount > 0` 时展示 |

**主创与真实理由组装（严格遵循数据诚实）**：
- `credits`：最多返回 3 位（优先 1 位 `director` + 2 位 `cast`，含 `profile_path` 优先，头像渲染必加 `object-cover object-top`）。
- `reasonZh / reasonEn`：严格由真实字段拼装（如 `"{year} · 评分 {rating} · {genre}"`、`"{year} · {month}月上映纪念"`、`"近 7 天新入片库"`、`"{country} 高分佳作"`），禁止编造虚构影评金句。

### 4.5 今日考古合规主题池（100% 对齐 `catalog.ts`）

仅保留满足候选数 `>= 6` 的主题参与每日轮换；当全库 `< 40` 部时（如 18 部 Demo 库），直接降级为通用主题「经典回顾 · 影史拾遗」（`release_year <= 2023`，`catalogUrl: '/catalog?section=archaeology&sort=rating'`）。

| `themeKey` | 标题（中 / 英） | SQL 候选条件 | `catalogUrl`（严格对齐 `YEAR_STOP_MAP` / `REGION_MAP`） |
| --- | --- | --- | --- |
| `1990s` | 90 年代胶片记忆 / `1990s Cinema` | `release_year BETWEEN 1990 AND 1999` | `/catalog?yearStop=1990s&sort=rating` |
| `pre1990` | 80 年代及更早影史瑰宝 / `Before 1990` | `release_year <= 1989` | `/catalog?yearStop=pre1990&sort=rating` |
| `2000s` | 2000 年代黄金时代 / `2000s Classics` | `release_year BETWEEN 2000 AND 2009` | `/catalog?yearStop=2000s&sort=rating` |
| `chinese_classics` | 华语往日佳作 / `Chinese Classics` | `release_year <= 2023 AND origin_country IN ('CN','HK','TW')` | `/catalog?section=archaeology&region=chinese&sort=rating` |
| `jp_classics` | 日本经典光影 / `Japanese Archive` | `release_year <= 2023 AND origin_country = 'JP'` | `/catalog?section=archaeology&region=jp&sort=rating` |
| `kr_classics` | 韩国往日高分 / `Korean Archive` | `release_year <= 2023 AND origin_country = 'KR'` | `/catalog?section=archaeology&region=kr&sort=rating` |
| `hidden_gems` | 高分冷门遗珠 / `Hidden Gems` | `release_year <= 2023 AND effective_rating >= 7.8 AND vote_count BETWEEN 50 AND 1500` | `/catalog?section=archaeology&minRating=7.8&sort=rating` |
| `same_month` | 历史上的本月上映 / `Released This Month` | `release_year <= 2023 AND strftime('%m', release_date) = 当前两位数月` | `/catalog?section=archaeology&sort=rating`（或置 `null` 隐藏「全部 →」） |

> 注意：`YEAR_STOP_MAP` 中**不存在 `1980s`**，`catalog.ts` 也不支持 `month` / 复合 `jp_kr` 参数，因此严格拆为 `pre1990`、`jp_classics`、`kr_classics`，保证每个「全部 →」跳转后结果与标题一致。

### 4.6 预告放映室（Trailer Lounge）选片规则
- 候选池：`media_videos` 中 `video_type IN ('Trailer', 'Teaser')`（优先 `'Trailer'`、中文或英文标题）且影片具备 `backdrop_path`、未 `skipped`。
- 取前 `60` 条高口碑/高热度候选，按日种子 + 软去重选出 `5` 部（尽量兼顾电影与剧集、不同年代与语言）。
- **每部仅保留 1 条主预告**，返回 `youtubeKey`、`videoTitle`、`videoType`、`language` 与影片 `MediaCard`。

### 4.7 数据库索引幂等迁移

在 `apps/server/src/db/migrations.ts` 的 `runMigrations()` 末尾幂等追加 2 条索引：

```sql
CREATE INDEX IF NOT EXISTS idx_media_created_at ON media_items(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_videos_media_type ON media_videos(media_id, video_type);
```

---

## 5. 前后端接口与共享 TypeScript 契约

在 `packages/shared/src/types.ts` 中新增/扩展以下类型：

```ts
export type HomeHeroSlotKey =
  | 'today_feature'
  | 'series_spotlight'
  | 'archive_rescreen'
  | 'world_cinema'
  | 'fresh_arrival'
  | 'watchlist_radar'
  | 'editors_pick';

export interface HomeHeroItem extends MediaCard {
  slotKey: HomeHeroSlotKey;
  kickerZh: string;
  kickerEn: string;
  reasonZh: string;
  reasonEn: string;
}

export type TonightMoodKey =
  | 'all'
  | 'quick'
  | 'masterpiece'
  | 'hidden_gem'
  | 'recent'
  | 'watchlist';

export interface TonightCreditBrief {
  id: number;
  nameZh: string | null;
  nameOriginal: string;
  profileUrl: string | null;
  roleType: CreditPerson['roleType'];
}

export interface TonightPickItem {
  media: MediaCard;
  mood: TonightMoodKey;
  kickerZh: string;
  kickerEn: string;
  reasonZh: string;
  reasonEn: string;
  credits: TonightCreditBrief[];
  poolCount: number;
}

export interface HomeTrailerItem {
  media: MediaCard;
  youtubeKey: string;
  videoTitle: string;
  videoType: string | null;
  language: string | null;
}

export interface HomeArchaeologySection {
  themeKey: string;
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
  catalogUrl: string | null;
  items: MediaCard[];
}

export interface HomePayload {
  curatedDay: string;
  seed: string;
  isCustomSeed: boolean;
  hero: HomeHeroItem[];
  watching: MediaCard[];
  trending: MediaCard[];
  tonightInitial: TonightPickItem | null;
  watchlistCount: number;
  top10: MediaCard[];
  recommended: {
    anchorTitleZh: string | null;
    anchorTitleOriginal: string | null;
    items: MediaCard[];
  } | null;
  trailerLounge: HomeTrailerItem[];
  archaeology: HomeArchaeologySection;
  /** @deprecated 保留空对象向后兼容，后端不再执行 14 次无效查询 */
  genreCovers: Record<string, string>;
  stats: {
    totalItems: number;
    demoItems: number;
    realItems: number;
  };
}
```

### API 端点规格

| 方法 & 路径 | 参数 | 返回 | 说明 |
| --- | --- | --- | --- |
| `GET /api/home` | `day?` (`YYYY-MM-DD`), `seed?` (≤ 32 字符) | `HomePayload` | 首页主聚合接口；只读 GET，兼容 `READ_ONLY_MODE=true` |
| `GET /api/home/tonight` | `mood?` (`TonightMoodKey`), `exclude?` (`1,2,3`), `day?` | `{ item: TonightPickItem \| null; availableMoods: TonightMoodKey[] }` | 「今晚看什么」交互切胶囊与「换一部」；当 `exclude` 耗尽候选池时自动重置池再抽并保证尽量不重复上一部 |
| `GET /api/lists/random` | 原有参数 + 新增可选 `exclude?` (`1,2,3`) | `{ item: MediaCard \| null }` | 保留向后兼容，内部复用 `services/tonight-picker.ts` 的无撞车抽样逻辑 |

---

## 6. 视觉、性能与红线检查表

严格对齐 `cinebox-ui-rules` 与 `AGENTS.md`：

1. **`dominantColor` 亮度钳位工具（`apps/web/src/lib/color.ts`）**：
   - 将 `#RRGGBB` 转为 HSL，强行钳位 `s = Math.min(s, 0.45)`、`l = Math.min(l, 0.26)`，再输出 `rgba(r, g, b, alpha)`（建议 Hero 氛围光 `alpha` `0.38 → 0` 径向渐隐）。
   - 解析失败或为空时回退 `#181A22`。
   - 氛围光层置于**暗渐变遮罩下方**，禁止使用大面积 CSS `filter: blur(...)`。
2. **Tailwind v4 `.relative/.absolute` 避坑**：
   - 所有铺底 `<CinemaImage>` 必须显式传 `className="absolute inset-0 h-full w-full"`，外层容器显式 `relative overflow-hidden`。
3. **禁止大面积 `backdrop-filter`**：
   - 胶片预览坞、选片台卡片、预告清单项一律使用实色暗面 `bg-[#13151B]` 或半透明纯色 `bg-[#0B0C10]/78` + `ring-1 ring-white/12`。`backdrop-filter` 仅留给顶栏、Modal、Drawer。
4. **动效性能红线**：
   - 统一复用 `apps/web/src/lib/motion.ts` 的 `CINEMA_EASE` / `TAB_SPRING`；仅动画 `transform` 和 `opacity`（胶片预览坞进度条使用 `scaleX` + `transform-origin: left`）。
5. **数据诚实红线**：
   - 严禁伪造预告时长、`4K HDR` 或虚构影评；
   - 文案降级链：中文模式简介 `overviewZhRefined || overviewZh || overviewOriginal`，引语 `taglineZh || overviewZhRefined || overviewZh`；英文模式优先 `overviewOriginal || overviewZh`。
   - 演职员竖版圆头像必须带 `object-cover object-top`。
6. **三断点响应式契约**：
   - **桌面 `1440px`（`xl+`）**：Hero 右下角显示 5 张 `16:9` 胶片预览坞（含 `2px` 走秒条）；选片台双栏（左控制/理由/主创，右 `16:9` 剧照舞台）；预告放映室左 62% 主屏 + 右 38% 5 项清单。
   - **平板/小笔电 `1024px`（`lg`）**：Hero 隐藏 5 张预览坞，切回细进度条防与左侧文案撞车；选片台与预告放映室保持紧凑双栏或合理换行，零文字截断叠压。
   - **移动端 `390px`**：Hero 保留左右触摸滑动与细进度条；选片台改为单栏上剧照下胶囊+操作；预告放映室改为**上 `16:9` 主屏 + 下横向滚动 `16:9` 胶片缩略条（`overflow-x-auto no-scrollbar`）**，总高约 `360px`，保证点选切换反馈同屏可见。
7. **局域网与 PWA 兼容性**：
   - 涉及复制仍走 `copyTextSafe()`；
   - 所有图片走 `resolveMediaUrl()`，且预告放映室绝不调用 `/media/yt/*`。

---

## 7. 分阶段实施计划与验收门禁

建议在新会话窗口按以下 4 个 Phase 顺序推进，每完成一个 Phase 先过门禁再继续：

### Phase 1：契约 + SQLite 索引 + 后端策展引擎与测试
- 扩展 `packages/shared/src/types.ts`（`HomePayload`、`HomeHeroItem`、`TonightPickItem`、`HomeTrailerItem`、`HomeArchaeologySection` 等）。
- `apps/server/src/db/migrations.ts` 追加 `idx_media_created_at` 与 `idx_media_videos_media_type`。
- 新建 `apps/server/src/services/home-curator.ts`（FNV-1a 确定性 Hash、软去重、Hero 5 席位与冷启动守卫、考古主题轮换、预告放映室、延伸锚点轮换）。
- 新建 `apps/server/src/services/tonight-picker.ts`（统一选片与 `exclude` 不重复逻辑）。
- 升级 `apps/server/src/routes/home.ts`（统一改用 `effective_rating`，移除无效 14 次 `genreCovers` 查询，新增 `GET /api/home/tonight`）。
- 升级 `apps/server/src/routes/lists.ts`（`/api/lists/random` 补充 `exclude` 并复用 `tonight-picker.ts`）。
- **门禁**：`pnpm typecheck` + 新增集成测试（覆盖：同日确定性、自定义 `seed` 换批、软去重、18 部 Demo 降级、空库、`READ_ONLY_MODE=true`、`exclude` 连抽不重复、跨日边界校验）。

### Phase 2：Hero 放映幕升级 + 日期换批条 + 动态考古 & 延伸推荐
- 新建 `apps/web/src/lib/color.ts`（`clampAmbientColor`）。
- 升级 `apps/web/src/lib/api.ts`（`getHome({ day, seed })`、`getTonight({ mood, exclude, day })`）。
- 升级 `apps/web/src/pages/HomePage.tsx`：
  - Hero 席位眉标 + 钳位氛围光 + `xl:` 5 张胶片预览坞与 `scaleX` 走秒进度条 + 键盘 `←/→`；
  - 「正在热播」标题栏右侧日期印记 + 「换一批」/「还原今日」；
  - 「今日考古」动态标题、真实副标题与合规 `catalogUrl`；
  - 「因为你喜欢」在 `readOnly` 下的文案适配；
  - 扩库/导入成功后确保 `invalidateQueries({ queryKey: ['home'] })`。
- **门禁**：`pnpm typecheck; pnpm build` + 1440px / 1024px / 390px 三端核查零叠字、零横向滚动、浅色剧照主色对比度达标。

### Phase 3：「今晚看什么 · 影院选片台」（融合每日一部）
- 新建 `apps/web/src/components/home/TonightStage.tsx`，默认渲染 `tonightInitial`，支持场景胶囊切换、「换一部」防重复抽签与 180ms 胶片换帧动效、主创圆头像（`object-cover object-top`）、直拉预告 / 进详情 / 加入想看闭环、以及 `readOnly` 下自动隐藏 `watchlist` 胶囊。
- 在 `HomePage.tsx` 的「正在热播」与「口碑 Top 10」之间挂载 `TonightStage`。
- **门禁**：连抽 5 次不重复、无 `backdrop-filter` 滥用、移动端高度克制。

### Phase 4：「预告放映室（Trailer Lounge）」+ 全量回归
- 新建 `apps/web/src/components/home/TrailerLounge.tsx`（PC 左 62% 右 38%；移动端上主屏下横滚胶片条；全部图片复用 `backdropUrl`，严禁 `/media/yt/*`；点击主屏拉起 `TrailerModal`）。
- 在 `HomePage.tsx` 的「因为你喜欢」与「今日考古」之间挂载 `TrailerLounge`。
- **门禁**：全仓 `pnpm typecheck; pnpm build; pnpm test` 通过，并在 **18 部 Demo 库 / 真实大库 / `READ_ONLY_MODE=true`** 三种模式及 **1440px / 1024px / 390px** 三断点下完成回归验收。

---

## 8. 涉及文件清单速查

| 类型 | 文件路径 | 改动概要 |
| --- | --- | --- |
| 新增 | `apps/server/src/services/home-curator.ts` | FNV-1a 确定性采样、软去重、Hero 5 席位、冷启动守卫、考古主题池、预告放映室、延伸锚点轮换 |
| 新增 | `apps/server/src/services/tonight-picker.ts` | 「今晚看什么」与 `/api/lists/random` 共享选片与 `exclude` 逻辑 |
| 新增 | `apps/web/src/lib/color.ts` | `clampAmbientColor(hex)` HSL 亮度/饱和度钳位工具 |
| 新增 | `apps/web/src/components/home/TonightStage.tsx` | 选片台 + 当日编辑部首推融合组件 |
| 新增 | `apps/web/src/components/home/TrailerLounge.tsx` | 预告放映室组件（PC 双栏 + 移动胶片条） |
| 修改 | `packages/shared/src/types.ts` | 扩展 `HomePayload` 及首页新 DTO 类型 |
| 修改 | `apps/server/src/db/migrations.ts` | 幂等新增 `idx_media_created_at` 与 `idx_media_videos_media_type` |
| 修改 | `apps/server/src/routes/home.ts` | 接入 `home-curator`、改用 `effective_rating`、移除 14 次无效 `genreCovers` 查询、新增 `GET /api/home/tonight` |
| 修改 | `apps/server/src/routes/lists.ts` | `/api/lists/random` 支持 `exclude` 并复用 `tonight-picker` |
| 修改 | `apps/web/src/lib/api.ts` | `getHome` 传 `day/seed`，新增 `getTonight` |
| 修改 | `apps/web/src/pages/HomePage.tsx` | Hero 预览坞与氛围光、日期印记换批条、挂载 `TonightStage` 与 `TrailerLounge`、考古动态头 |
| 测试 | `apps/server/test/*`（按现有测试命名约定新增） | 首页策展引擎与选片台集成测试 |
