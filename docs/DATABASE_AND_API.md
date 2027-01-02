# Cinebox 数据库表结构与 REST API 契约

## 1. 数据库设计（SQLite / `node:sqlite`）

文件位置：`data/cinebox.db`（开启 `WAL`、`foreign_keys = ON`、`busy_timeout = 5000`）。

### 核心表
| 表名 | 用途 |
| --- | --- |
| `media_items` | 电影与剧集主表（双语标题、原名、简介、AI 精修字段、`studios_json` 出品方/首播台、多源评分与预计算 `effective_rating`、分级/地区/连载状态、本地图片与远端路径、`blurhash`、`dominant_color`、`popularity`、`vote_count`、`source_tag`） |
| `media_genres` | 归一化分类关联表 `(media_id, genre_key)`（解决 TMDB 电影/剧集 Genre ID 不统一问题） |
| `media_providers` | 流媒体平台关联表 `(media_id, provider_key, region)`（支持 `US`/`HK`/`TW` 在播版权及剧集 `ORIGINAL` 原属网络；`max` 统一显示为 `HBO Max`） |
| `media_vibe_tags` | 规范化氛围标签关联表 `(media_id, tag)`，替代 `LIKE` 全表扫描 |
| `people` | 演职员主表（`tmdb_person_id`、双语姓名、头像本地与远端路径、简介、生日） |
| `media_credits` | 作品与影人关系 `(media_id, person_id, role_type, character_name, display_order)` |
| `media_videos` | YouTube 官方预告与花絮 `(media_id, youtube_key, title, video_type, language, published_at)` |
| `media_relations` | 相似/推荐关系 `(source_media_id, target_tmdb_id, target_media_type, target_media_id, relation_type, rank)` |
| `tv_seasons` | 剧集分季信息与按需缓存的 `episodes_json` |
| `user_states` | 单用户状态机 `(media_id, status, progress_text, personal_rating, note, updated_at)`，`status IN ('watching','watchlist','watched','skipped')` |
| `collections` / `collection_items` | 自定义主题片单合集 |
| `jobs` | Phase 2 持久化优先级任务队列（AI 精修 / 雪球扩充 / 多源评分补全） |
| `api_usage` | 每日外部 API 配额账本与 429 熔断冷静期 `(provider, day_utc, request_count, blocked_until, last_error)` |
| `expand_cursors` | 安全分批扩库轮巡游标 `(track_key, next_page, last_run_at, items_added)` |
| `sync_logs` | 同步日志与统计 |
| `award_ceremonies` | 三大奖项届次元数据 `(award_body, ceremony_number, ceremony_year, ceremony_date, status, editorial_tagline, highlights_json, synced_at)`，`award_body CHECK IN ('oscars','emmys','golden_globes')`，`UNIQUE(award_body, ceremony_year)`（艾美奖统一存赛季归属年以规避 2024 年第 75/76 届冲突） |
| `media_awards` | 获奖与提名明细（含非空确定性 `dedupe_key`、`media_type` 联合关联 `media_items(tmdb_id, media_type)`，及可选 `track` / `network` / `season_number`），`UNIQUE(award_body, ceremony_year, category_key, dedupe_key)` |
| `award_film_notes` | 作品届次级策展授奖词 `(award_body, ceremony_year, tmdb_id, media_type, citation_zh, llm_model, updated_at)` |
| `media_fts` | FTS5 虚表（`tokenize=trigram`），索引片名/原文片名/导演/演员；搜索词去空格 `< 3` 字符自动回退 `LIKE` |

### 核心覆盖索引（大容量支撑）
- `idx_media_effective_rating ON media_items(effective_rating DESC, popularity DESC)`
- `idx_media_type_effective_rating ON media_items(media_type, effective_rating DESC)`
- `idx_media_origin_country ON media_items(origin_country)`
- `idx_genres_key_media ON media_genres(genre_key, media_id)`
- `idx_providers_key_media ON media_providers(provider_key, media_id)`
- `idx_vibe_tag_media ON media_vibe_tags(tag, media_id)`
- `idx_media_created_at ON media_items(created_at DESC)`
- `idx_media_videos_media_type ON media_videos(media_id, video_type)`
- `idx_media_awards_body_year ON media_awards(award_body, ceremony_year DESC, is_winner DESC)`
- `idx_media_awards_category ON media_awards(award_body, category_key, ceremony_year DESC)`
- `idx_media_awards_tmdb_type ON media_awards(tmdb_id, media_type, award_body)`
- `idx_media_awards_person ON media_awards(person_tmdb_id, award_body, ceremony_year ASC)`
- `idx_media_items_imdb_id ON media_items(imdb_id) WHERE imdb_id IS NOT NULL`

### 统一分类映射（`@cinebox/shared`）
TMDB 剧集的组合分类会被展开为多个标准 `genre_key`：
- TV `10765` (*Sci-Fi & Fantasy*) → `['scifi', 'fantasy']`
- TV `10759` (*Action & Adventure*) → `['action']`
- TV `10768` (*War & Politics*) → `['war', 'drama']`
- 电影与剧集其余分类统一映射到：`scifi`, `mystery`, `action`, `drama`, `crime`, `animation`, `documentary`, `thriller`, `comedy`, `fantasy`, `horror`, `romance`, `war`, `family`。

### 磁吸年份时间轴档位（`YEAR_RULER_STOPS`）
`all` | `pre1990` | `1990s` | `2000s` | `2010_2016` | `2017` | `2018` | `2019` | `2020` | `2021` | `2022` | `2023` | `2024` | `2025` | `2026`

---

## 2. REST API 契约

所有接口前缀为 `/api`，返回 JSON；启用 `authPassword` 后，除 `/api/health`、`/api/auth/*` 外均要求有效 Cookie 会话。

### 发现与筛选
- `GET /api/home` — 首页「今日放映大厅」聚合接口（只读，兼容 `READ_ONLY_MODE`）：
  - 查询参数：`day?`（`YYYY-MM-DD`，缺省 `Asia/Shanghai` 当日，校验在服务端 UTC ±1 天内）、`seed?`（可选自定义洗牌种子，最多 32 字符）。
  - 返回：`curatedDay`、`seed`、`isCustomSeed`、`hero`（5 席位策展 + 冷启动守卫）、`watching`（在追剧集，条件显示）、`trending`（16:9 横滑）、`tonightInitial`（融合「每日一部」的选片台默认态，含最多 3 位主创头像与真实推荐理由）、`watchlistCount`、`top10`（贝叶斯加权评分，走 `effective_rating`）、`recommended`（最近 5 部watched/watching按日种子轮换锚点）、`trailerLounge`（最多 5 部官方预告/先导，仅复用本地 `backdropUrl`）、`archaeology`（动态合规主题 `{ themeKey, titleZh, titleEn, subtitleZh, subtitleEn, catalogUrl, items }`）、`awardsShowcase`（共享 `services/awards-showcase.ts` `buildAwardsShowcase()` 聚合的 `AwardShowcaseEntry[]`，固定顺序 `oscars → golden_globes → emmys`，供首页颁奖季预览零延迟切换）、`genreCovers`（已废弃保留 `{}`）、`stats`。
- `GET /api/home/tonight` — 「今晚看什么 · 影院选片台」交互抽片接口（复用 `services/tonight-picker.ts`）：
  - 参数：`mood?` (`all|quick|masterpiece|hidden_gem|recent|watchlist`)、`exclude?`（逗号分隔 ID，耗尽后自动重置且避开上一部）、`day?` (`YYYY-MM-DD`)。
  - 返回：`{ item: TonightPickItem | null, availableMoods: TonightMoodKey[] }`（`READ_ONLY_MODE` 下自动排除 `watchlist`）。
- `GET /api/discover` — 第三 Tab「专题」动态策展期刊聚合接口（只读，兼容 `READ_ONLY_MODE`）：
  - 查询参数：`day?`（`YYYY-MM-DD`，缺省 `Asia/Shanghai` 当日，校验 UTC ±1 天内）、`seed?`（自定义洗牌种子，最多 32 字符）、`exclude?`（逗号分隔上一期最多 12 个 Spotlight `id`，放宽 Slide 02 焦点厂牌/导演与 Slide 03 抽样池以实现「换一期」3 张轮播整组全换）。
  - 返回：`curatedDay`、`seed`、`isCustomSeed`、`spotlights`、`collections`（5 张 Bento 策展卡，非只读带 `watchedCount`）、`studios`、`allStudios`、`directors`、`duos`、`actors`、`eras`、`awardsShowcase`、`stats`。
- `GET /api/discover/collections/:slug` — 策展专刊详情接口（只读，兼容 `READ_ONLY_MODE`）：
  - 查询参数：`day?`（`YYYY-MM-DD`）。支持 14 类 `slug`：`hall-of-fame`、`prestige-tv`、`hidden-gems`、`anniversary-MM`、`vibe-*`、`genre-*`、`region-*`、`runtime-*`、`era-*`、`awards-crossover-oscar-globe`、`awards-crossover-emmy-globe`、`awards-acclaimed-nominees`、`duo-<dirId>-<actId>`。
  - 返回：`defaultView`（`timeline|wall`）、`stats`（`totalCount`/`avgRating`/`yearRange`，`READ_ONLY_MODE` 下省略 `watchedCount` 且条目 `userState` 置 `null`）、`duo?`、`items`（上限 240，时间轴按年代均衡抽取后正序排列）与可选 `awardsByMediaId`（单次索引批量查询 `media_awards WHERE is_winner = 1` 并严格按 `(tmdb_id, media_type)` 匹配，每片最多 3 项重要获奖摘要）。
- `GET /api/catalog` — 多维筛选片库：
  - 参数：`section` (`trending|top_rated|archaeology`), `topScope` (`all|recent`，仅 `top_rated` 生效), `type` (`all|movie|tv`), `genre`, `region` (`all|chinese|us|jp|kr|gb|eu|other`), `yearStop`, `provider`, `studio`（厂牌精确匹配）, `vibe`, `minRating`, `hideWatched` (`true|false`), `includeSkipped` (`true|false`), `sort` (`rating|year|popularity|recent`), `page`, `limit`
- `GET /api/catalog/count` — 与 `/api/catalog` 同筛选参数，仅返回 `{ count }`（供移动端抽屉滑块实时计算）。

### 详情与个人状态
- `GET /api/media/:id` — 返回完整详情、双语简介、`studios`（出品方/首播台）、AI 精修信息（`llmModel`/`refinedAt`）、多源评分、演职员、预告片、相似推荐、剧集季概览、所属合集与个人状态。
- `GET /api/media/:id/seasons/:season` — 读取缓存或按需向 TMDB 拉取剧集分季选集。
- `POST /api/media/:id/state` — Body: `{ status: 'watching'|'watchlist'|'watched'|'skipped'|null, progressText?: string, personalRating?: number|null, note?: string }`（标记 `watching`/`watchlist`/`watched` 且已配 TMDB Key 时自动入队 `P1` 相似推荐雪球）。
- `POST /api/media/:id/refine` — 对单部影片立即执行 OpenAI 兼容 AI 文案精修（更新 `tagline_zh` / `overview_zh_refined` / `media_vibe_tags`）。
- `POST /api/media/:id/ratings` — 对单部真实影片立即从 MDBList / OMDb 刷新 IMDb / 烂番茄 / Metacritic 评分并同步更新 `effective_rating` 与 `ratings_updated_at`。

### 片单与合集
- `GET /api/lists` — 按状态返回 `watching` / `watchlist` / `watched` / `skipped` 与 `collections`（含各组计数与卡片）。
- `GET /api/lists/random` — Query: `status` (默认 `watchlist`), `genre?`, `maxRuntime?`, `exclude?`（逗号分隔 ID，复用 `services/tonight-picker.ts` 无撞车抽样逻辑，无 `ORDER BY RANDOM()`）— 返回 `{ item }`。
- `GET /api/collections` / `POST /api/collections` / `DELETE /api/collections/:id`
- `POST /api/collections/:id/items`（`{ mediaId }`）/ `DELETE /api/collections/:id/items/:mediaId`

### 三大奖项典藏（`body=oscars|emmys|golden_globes`）
- `GET /api/awards/ceremonies?body=` — 返回已入库届次摘要列表（供时间轴与历届速览使用；`body` 兼容 `'golden-globes'`）。
- `GET /api/awards/ceremonies/:year?body=` — 返回单届全景数据（含统计切片、获奖作品队列、导演表演荣誉、特色长片与工艺分组；艾美奖额外返回 `trackWinners` 与标准化 `networkBreakdown`，为获奖剧集按 `tv_seasons` 与官方资格窗口 `(Y-1)-06-01 ~ Y-05-31` 计算参评 `seasonNumber` 与 `seasonAirYear`，并对当届仅获通用工艺奖的剧集按历届主赛道自动回填 `track`；`craftWinners` / `featureWinners` 按 `category_key + filmGroupKey` 去重以完整保留并列/分项多赢家）。
- `GET /api/awards/films/:tmdbId?body=&year=&mediaType=` — 返回专属档案抽屉数据（当届获奖/提名明细、授奖词、主创跨届轨迹、预告片段与多届年份列表；艾美奖额外返回 `cumulativeTotals`、`seriesArc` 含 `seasonNumber`/`seasonAirYear` 与当前届次 `seasonNumber`/`seasonAirYear`）；未传 `mediaType` 时取该奖项 `defaultMediaType`（金球奖为 `null`，建议显式传递 `movie|tv`）。
- `GET /api/awards/dossier?body=&year=&tmdbId=&title=&mediaType=` — 支持 `tmdbId` 或片名兜底（中英文精确大小写不敏感匹配 + `normalizeAwardText` 归一化兜底），用于未绑定 TMDB ID 的历史归档条目打开获奖档案抽屉。
- `GET /api/awards/chronicle?body=&category=all|...&decade=&tag=` — 返回按奖项纵览海报墙与个人已看进度。
- `POST /api/admin/awards/seed`（Body: `{ body? }`）— 幂等导入对应奖项静态种子底库（受 `READ_ONLY_MODE` 拦截返回 403）。
- `POST /api/admin/awards/sync`（Body: `{ body?, year?, force? }`）— 触发指定届次同步追新（受 `READ_ONLY_MODE` 拦截返回 403）。
- `POST /api/admin/awards/curate`（Body: `{ body?, limit?, force? }`）— 批量入队 AI 策展年度定调与授奖词任务（受 `READ_ONLY_MODE` 拦截返回 403）。

### 影人
- `GET /api/people` — 影人列表（支持 `q` 与分页）。
- `GET /api/people/:id` — 影人详情 + 按年份/评分排序的本地作品墙（附个人状态与进度统计、主奖项摘要 `awards` 与全奖项汇总 `awardsByBody`）。
- `POST /api/people/:id/sync` — 向 TMDB 同步该影人的代表作入本地库。

### 搜索与联网入库
- `GET /api/search?q=` — 本地秒搜（`media` + `people`）。
- `GET /api/tmdb/search?q=` — TMDB 联网搜索（自动识别 TMDB URL 与 `tt...` IMDb ID）。
- `POST /api/tmdb/import` — Body: `{ tmdbId, mediaType: 'movie'|'tv', initialStatus? }`，拉取入库并返回 `{ mediaId, item }`。

### 管理、配置与局域网
- `GET /api/health` — 健康检查。
- `GET /api/config` / `PATCH /api/config` — 读取（脱敏 Key）与热更新配置。
- `POST /api/admin/test-tmdb` — 使用当前/传入的 Key 与代理测试 TMDB 连通性。
- `POST /api/admin/test-ai` — 测试 OpenAI 兼容 AI 接口（DeepSeek / Ollama / 自定义）连通性。
- `POST /api/admin/refine-batch` — 批量为未精修影视入队 `P2` AI 精修任务。
- `POST /api/admin/test-ratings` — 测试 OMDb / MDBList 连通性（固定探测 `tt0111161`）。
- `POST /api/admin/ratings-batch` — 批量为未补全评分的真实影视入队 `P3` 多源评分任务（单次上限 50）。
- `POST /api/admin/backfill-studios` — 为存量真实片库补齐 `studios_json`（出品方/首播台）与剧集原属网络（默认单批上限 40）。
- `GET /api/admin/status` — 同步任务状态、进度条、`jobs` 队列统计、`quotas` 今日安全配额快照、`cache` 媒体缓存统计、片库统计（含 `refinedCount` / `ratedImdbCount`）、最近同步日志。
- `POST /api/admin/init` — 后台启动冷启动一键初始化片库（近期 7 天内已同步自动跳过，遇配额上限安全停止）。
- `POST /api/admin/sync` — 后台启动一次增量同步（受最小同步间隔与每日配额约束；可传 `{ force: true }` 跳过间隔检查）。
- `POST /api/admin/expand` — 启动一次安全分批扩库任务（未指定 `trackKey` 时优先补齐 **奥斯卡 → 金球奖 → 艾美奖** 缺失片源，获奖优先且不受 `maxLibraryItems` 阻断；补齐后自动转入 12 个精选维度常规扩库，常规维度仍受 `maxLibraryItems` 约束；仅入库元数据不预下载大图，受每日配额与 `expandBatchSize` 上限控制；支持 `{ limit?, trackKey? }`）。
- `GET /api/admin/export` — 导出个人状态与自定义合集备份 JSON（`version: 1`，按 `tmdb_id + media_type` 关联）。
- `POST /api/admin/import-backup` — 导入备份 JSON 恢复个人状态与合集（按 `tmdb_id + media_type` 匹配本地库）。
- `GET /api/admin/backup-db` — 通过 SQLite `VACUUM INTO` 导出一致性数据库快照 `.db`。
- `POST /api/admin/cache-prune` — 清理 `data/media/` 中无数据库引用的孤立缓存文件。
- `POST /api/admin/cache-clear` — 一键清空所有非演示图片缓存（数据库保留，浏览时自动按需重下）。
- `POST /api/admin/seed-demo` / `POST /api/admin/clear-demo` — 载入/清除 18 部演示片库。
- `GET /api/admin/lan-info` — 返回局域网 IP、访问 URL 列表与内联 SVG 二维码。

### 可选鉴权
- `GET /api/auth/me` — 返回 `{ authEnabled, authenticated, readOnly }`。
- `POST /api/auth/login` — Body: `{ password }`，校验通过设置 HttpOnly Cookie。
- `POST /api/auth/logout` — 清除会话 Cookie。

### 本地静态与按需缓存
- `GET /media/*` — 直接输出 `data/media/` 下的 WebP 资源并带强缓存头；若请求路径匹配数据库中的远端路径且本地尚未缓存，自动通过分流代理拉取转码落盘（Pull-through Cache）。
