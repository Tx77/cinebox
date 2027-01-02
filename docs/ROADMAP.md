# Cinebox 路线图与阶段验收

## Phase 1：骨架与核心全栈闭环（已完成，待验收）
- [x] 确立技术栈（Node 24 + Hono + `node:sqlite` + sharp + React 19 + Tailwind v4 + Motion + Vaul + Embla）
- [x] 更新 `AGENTS.md`、`docs/` 与 `.agents/skills/`
- [x] Monorepo 与 `@cinebox/shared`（统一分类映射、平台映射、15 档磁吸年份尺、DTO 类型）
- [x] 后端 `apps/server`：SQLite 建表 + FTS5 trigram、HTTP/SOCKS5 分流代理、TMDB v3 同步、sharp WebP 缓存 + Pull-through、18 部本地生成演示片库、全量 REST API、可选密码鉴权、二维码局域网信息
- [x] 前端 `apps/web`：首页（Hero + 追更 + 16:9 横滑 + Top 10 + 延展 + 考古）、分类与年份刻度尺（PC 6 列 + 移动端 3 列 & Vaul 筛选抽屉）、详情页（无字剧照 + 预告弹窗 + 分季选集 + 外链/安全复制）、片单页（含随机抽签与个人评分短评）、影人页、`Cmd+K` 全局搜索与联网入库、控制台设置抽屉
- [x] 验证：`pnpm typecheck`、`pnpm build`、`pnpm test`（6/6 通过）、实机启动 + 桌面/移动 E2E 巡检（修复 `/media/:id` 路由遮蔽、预告弹窗居中、顶栏毛玻璃与暗色开关、局域网 RFC1918 IP 优先级）

## Phase 2：AI 精修、自动雪球扩充与筛选体验升级（已完成）
- [x] OpenAI 兼容 AI 客户端（DeepSeek / 本地 Ollama / 自定义）与 Zod 严格 JSON 校验 + 短简介防幻觉跳过
- [x] 基于 `jobs` 表的持久化单并发优先级任务队列（P0 手动精修 → P1 标记触发雪球推荐 depth=1 → P2 批量精修）
- [x] 控制台新增 AI 连通测试、批量精修与任务队列实时状态；详情页新增 AI 精修标识、原文/精修切换与单部润色
- [x] 信息架构与筛选升级：PC/移动端统一 4 大入口（首页 / 片库 / 影人 / 片单）、新增「国家/地区」分类筛选与 `section` 专题筛选、引入 `@radix-ui/react-select` 暗黑毛玻璃下拉框并修复滚动锁 0px 抖动、重做无边框弹簧滑块类型胶囊
- [x] 视觉与数据打磨：统一 `CinemaImage` BlurHash 交叉淡入 + `kenBurns` 落位（修复 Tailwind v4 `.relative` 覆盖 `.absolute`）、空间位移入场动效、预告弹窗多源切换、SQLite 大容量覆盖索引与片库分页、三层 `ProviderBadge`（`HBO Max` 全称）+ 详情页出品方/首播台双维度回填

## Phase 3：多端打磨与原生壳
- [x] 完善 Web PWA（`manifest.webmanifest`、暗黑影院多尺寸图标、`apple-touch-icon`、生产环境轻量离线兜底 Service Worker、桌面安装引导与 TMDB 合规声明）
- [x] PC 本地一键桌面启动（`Start-Cinebox.bat` / `Stop-Cinebox.bat` + Edge/Chrome `--app` 独立窗口 + Vite `manualChunks` 分包 + `docs/LOCAL_GUIDE.md`）
- [ ] Capacitor Android APK（Haptics 微震反馈对接年份尺与长按菜单、系统返回键、扫码绑定后端地址、明文 HTTP 安全配置）
- [ ] 按需补 PC 轻量托盘壳或 Docker Compose 一键部署腾讯云

## Phase 4：多源评分增强、限流防封与数据备份（OMDb / MDBList 已完成）
- [x] 按需接入 MDBList / OMDb API（IMDb / RT / Metacritic 评分），支持详情页单部刷新、入库后低优先级队列异步补全与批量补全
- [x] 全局 API 防封保护：持久化 `api_usage` 每日配额账本、串行最小间隔节流、429 `Retry-After` 退避熔断冷静期、雪球扩充日上限、同步最小间隔与新鲜度跳过
- [x] 数据备份与缓存治理：导出/导入个人片单 JSON、SQLite `VACUUM INTO` 一致性快照下载、孤立 WebP 媒体缓存统计与一键清理
- [ ] 可选低频豆瓣 ID / 评分缓存层（严禁放入主同步链路）

## Phase 5：公网只读展示、安全扩库与「专题」策展改版（已完成）
- [x] `READ_ONLY_MODE` 只读展示模式：环境变量驱动，后端强制拦截所有写操作与 `/api/admin/*`、`/api/tmdb/*`（403）并脱敏配置，前端隐藏控制台、入库、标记与编辑入口
- [x] 两阶段安全扩库策略：12 条精选赛道（`balanced` / `latest_first` / `classics_first`），建库期默认 `180 部/天`、达到目标库容上限（默认 `3,000 部`）自动停止历史扩库仅保留每日追新；支持开机代理就绪重试
- [x] 第三 Tab 改版为「专题」策展中心（`/discover`）：焦点轮播、主题策展、王牌厂牌与出品方（`studio` 精确筛选）、大师导演志、影史年代巡礼、高产银幕面孔；升级影人详情页沉浸剧照头图与角色筛选，提供 `scripts/warm-people-bios.mjs` 批量补全简介
- [x] 运维脚本：新增 `scripts/warm-media-cache.mjs` 与默认纯 DB 轻量的 `scripts/sync-to-server.mjs`（支持按需 `--with-media` / `--with-app`）；桌面启动脚本默认开启 `AUTO_CLOUD_SYNC=true`（扩库后自动同步 DB/增量媒体，可手动覆盖）
- [x] 后续专题深化探索（已于 Phase 5.11 全量完成）
- [x] 绑定正式域名与 Caddy 自动 HTTPS 上线（`https://cinebox.neoqiqi.com`，Let's Encrypt 自动续期）

## Phase 5.5：首页「今日放映大厅」升级与全站动效/加载打磨（已完成）
- [x] 后端策展引擎（`services/home-curator.ts`）与统一选片服务（`services/tonight-picker.ts`）：FNV-1a 确定性采样、软去重回补、Hero 5 席位与冷启动守卫、延伸锚点轮换、Trailer Lounge（零 `/media/yt/*`）、合规考古主题轮换；评分统一走 `effective_rating`，移除 14 次无效 `genreCovers` 查询，新增 `idx_media_created_at` 与 `idx_media_videos_media_type` 索引
- [x] 首页升级：Hero 席位眉标 + HSL 钳位环境光 + `xl:` 5 张胶片预览坞与 `2px` 同步走秒条（支持 Hover/触摸定格与键盘 `←/→`）、`正在热播` 日期印记与「换一批 / 还原今日」、融合「每日一部」的 `TonightStage` 选片台、`TrailerLounge`（PC 62/38 双栏 + 移动胶片条）、动态主题考古头与只读模式适配
- [x] 视觉与动效精修：修复 Tailwind v4 独立 `scale`/`translate` 属性过渡失效问题（新增 `.cinema-card-motion` / `.cinema-img-motion`），全站卡片去白框并保留丝滑 hover 放大；修复首页与详情页头图底边亚像素接缝（多段底部渐隐至 `10%` 实色 `#0B0C10` + `-inset-px` + 下方全宽 `-mt-1`）；修复详情页 `分季选集` Tab `whileInView` 空白问题；新建极简单色细环 `CinemaLoader` 替换首页/片库/专题/详情/分季/影人页全部灰块骨架，详情页支持缓存预填秒开
- [x] 验证：新增 `apps/server/test/home.test.ts`，全量 `pnpm test`（19/19）、`pnpm typecheck`、`pnpm build` 及多模式三断点实机浏览器回归通过

## Phase 5.8：奥斯卡 30 年典藏专题（已完成）
- [x] Phase 1 · Step 1：数据底座（`award_ceremonies` / `media_awards` 含 `dedupe_key` / `award_film_notes` + 复合索引）、1996–2026 静态种子导入（31 届、3,103 条去重记录）与 4 个只读 `/api/awards/*` + 3 个 `/api/admin/awards/*` 接口
- [x] Phase 1 · Step 2：每年 3 月自动追新服务（Wikidata SPARQL 优先 + Wikipedia/OpenAI 兜底）、`awards_media_sync` 独立队列（受 `tmdb` 配额保留线 `>= 80` 保护）、`03:20` 错峰定时任务 + 开机补偿 + `AUTO_CLOUD_SYNC`
- [x] Phase 1 · Step 3：香槟金光学精密组件（月桂图标、莱卡极细环刻表盘、瑞士光丝刻度、单轴对焦标尺/大数字矩阵、单轨吸顶磁吸光轨）与 `/discover/awards` 届次舞台（三屏收口 + 双向聚光灯 + 艾美奖占位）
- [x] Phase 1 · Step 4：影片专属奥斯卡档案抽屉（PC Portal 右抽屉 / 移动 `vaul` 底抽屉 + `?film=` 深链）、按奖项纵览 30 年画廊（`全部汇总` + 补片进度 + 移动 3 列海报墙）、全量回归与 E2E 验收（含 `READ_ONLY_MODE=true` 守卫）
- [x] Phase 2 · Step 5：AI 策展文案批处理（`awards_ai_curate`，配置就绪时自动生成年度定调与授奖词，未配置时优雅跳过）、影人 30 年冲奥轨迹弧线、纵览高阶策展标签（横扫局/最大陪跑/独立厂牌奇迹/非英语破局）、详情/影人页月桂微标反向跳转与实机 E2E 验收
- [x] 收尾性能优化（零境外外链，保持离线/局域网可用）：Vite 构建插件裁剪 `@fontsource/noto-sans-sc` 仅保留简体分片（剔除 `extra` 7.6 MB 生僻字包与冗余子集），将 `Outfit` + `Noto Sans SC` 移至 `AwardsPage` 按需懒加载，并对 6 个二级路由做 `React.lazy` + `Suspense` 分包；服务端启用 `hono/compress`（gzip）与 SPA fallback `Cache-Control: no-cache`，补全搜索/抽签/影人页 `resolveMediaUrl` 宽度档位。量化收益：首屏 `index-*.css` `554.6 → 121.7 KB`（gz `192.2 → 17.4 KB`，-90.9%）、主包 `index-*.js` `309.0 → 138.0 KB`（gz `78.5 → 39.4 KB`，-49.8%）、`.woff2` 产物 `14.72 → 7.06 MB`（-52.1%）、`dist/assets` 总量 `16.24 → 8.45 MB`（-48.0%）、`/api/home` 传输 `138.9 → 48.8 KB` gz、`/api/awards/ceremonies/2024` `45.9 → 6.5 KB` gz
- [x] 多奖项底座泛化重构（2026-12-29）：扩展 `AwardBody` 与 `AWARD_BODY_META`（`oscars` / `emmys` / `golden_globes`）、SQLite 三表 `CHECK` 约束无损自动迁移与 `track` / `network` / `season_number` 字段、后端路由/服务去硬编码与 TV/电影联合去重、CSS `[data-award-theme]` 语义变量（含艾美观众缘中性银白 `#D4D4D8` 防撞色）、`AwardBodyIcon`（内联 `EmmyAtomIcon` & `GlobeMeridianIcon`）、5 处 Portal 主题透传及跨页 `?body=` 徽标联动（`pnpm test` 31/31 通过）

## Phase 5.9：艾美奖（Primetime Emmy Awards）典藏专题（已完成并上线，2026-12-29）
- [x] 视觉参考图、极细原子图标与技术评审定稿（含 6 项红线与 ~33 项标准品类字典）
- [x] 补充 `EMMY_CATEGORIES` 与离线校验种子 `emmys-seed-1996-2026.json`（31 届、4,380 条记录，赛季归属年规避 75th/76th 冲突、标准化 `network`、全量简体中文片名对齐）
- [x] 扩展后端增量字段（`trackWinners` / `networkBreakdown` / `cumulativeTotals` / `seriesArc`）与 9 月追新（Wikidata `P4983` + Wikipedia/OpenAI 兜底）
- [x] 解锁顶栏 `艾美奖 Emmys`、暖钛银主题与斜切三屏 Hero、电视网获奖比例条与自动轮播分栏展台、共用 4 章节均衡档案抽屉、6 列无边框一屏历届目录、去 AI/开发味自然编辑文案与 `DiscoverPage` 多奖项入口升级，完成桌面/移动/只读 E2E 验收
- [x] 每日自动扩库优先级升级：`oscars → golden_globes → emmys → 12 常规维度`（缺失奖项优先补齐且不受 `maxLibraryItems` 阻断，常规维度仍受上限约束）
- [x] 典藏页性能、季号精度与交互精修（2026-12-29）：新增 `GET /api/awards/dossier` 片名兜底接口（修复 `tmdb_id IS NULL` 条目打不开档案）；补回 Tailwind v4 `button` 手型光标；`CinemaImage` 有界缓存/`20×15` BlurHash/加载后卸载模糊 `<canvas>`；全奖项卡片去边框改克制双层阴影与实色封底防白条；全站互斥切换统一 `layoutId` + `TAB_SPRING`；移动端 `vaul` 底部抽屉去单边 `border-t`、`z-[90]/z-[91]` 与 Hero `maskImage` 防 1px 亮缝；修复移动端抽屉内打开 `TrailerModal` 无法关闭（Portal `z-[130]` + `pointer-events-auto` + `vaul` 静态 `modal` 事件守卫，Toast `z-[140]`）；艾美工作台统一固定三赛道（`01 剧情 / 02 喜剧 / 03 限定剧`，工艺赢家全部在下方全展开）；基于 `tv_seasons` 与官方资格窗口精准匹配参评季号与播映年（`第 N 季 · YYYY`），同步脚本新增 `pickBestEmmyTvCandidate()` 防未来重拍剧 TMDB 错配；无损性能优化保留全部原动画（`<LayoutGroup id="pc-nav">` 隔离、悬停预载分包与查询、`staleTime: 5m / gcTime: 30m`、列表去实时 `backdrop-blur`、`InfiniteData` 缓存预填、`DiscoverPage` 微缩海报轻 `<img>` + `content-visibility: auto`、`TrailerLounge` 视口预载），`pnpm test` 37/37 通过

## Phase 5.10：金球奖（Golden Globe Awards）典藏专题（已完成并上线，2026-12-29）
- [x] 底层玫瑰古铜色板、`GlobeMeridianIcon`、SQLite `CHECK`、电影/剧集混合 `tmdb_id` 隔离与 1 月追新窗口预留
- [x] 视觉参考图（`refs/01~04.jpg` + Gemini 定稿）、`GLOBE_TRACKS` / 27 类目 `GOLDEN_GLOBE_CATEGORIES` 与离线校验种子 `golden-globes-seed-1996-2026.json`（第 53–83 届，4,001 条记录，100% TMDB ID 对齐、按历史设立年份收录、`2023` 双剧集配角与 `1999` 并列赢家保留、`音乐 / 喜剧` 译名规范化、`awards-seed.ts` `ON CONFLICT` 同步刷新 `category_name_zh`）
- [x] 解锁顶栏 `金球奖 Golden Globes`、`DiscoverPage` 三列并排入口、双介质筛选、1 月追新（Wikidata `P4947`/`P4983` + Wikipedia/OpenAI 兜底）、垂直双半球主舞台（`GlobeDualHero`）、12 列全出血展台 + 无边框 `16:9` 缩略图目录（`GlobeGalaWorkbench`）、通栏 5 阶玫瑰古铜出品/平台光条 + 按需单行同年奥斯卡重合胶囊、荣誉殿堂独立局部切换与统一 `5 列` `3:4` 肖像廊 / 剧集 3 项大奖 `16:9` 宽卡、历届目录双头奖预览与抽屉跨奖直达胶囊
- [x] 固化全站奖项专题字体与字号红线（`Outfit` + `Noto Sans SC`、`>= 13px` 正文/关键数据），并将三大奖项 H5 首屏统一升级为 `min-h-[calc(100dvh-104px)]` 满高无字剧照全出血铺底 + 无框极简底线轨道切换条
- [x] 三大奖项入口重构与全站视觉精修（2026-12-29）：新增共享 `buildAwardsShowcase()` 聚合接入 `/api/discover` 与 `/api/home`，上线 `/discover` 三联巨幕典藏廊（`DiscoverAwardsTriptych`）与首页颁奖季典藏预览（`HomeAwardsShowcase`，按月份自动默认当季奖项）；艾美奖 `99deg` 斜切与金球奖双半球升级轻盈 `blur(8px)` `opacity: 0.52` 羽化模糊接缝；修复金球奖右侧获奖列表标题可读性、首项截断 Bug（`relative` + `getBoundingClientRect()`）并补回艾美奖同款 `layoutId` hover 滑块；新增 `useDelayedSpotlight(500, 80)` 统一三专题 `0.5s` 延时联动；全站落地 `.cinema-scrim-mask` / `.cinema-scrim-mask-tall`、`.cinema-card-motion` GPU 裁剪隔离与无框/去 `ring-1` 防锯齿加固，根治亮底图圆角底部漏光白线

## Phase 5.11：「专题」每日策展期刊与专刊详情页（已完成，2027-01-02）
- [x] 动态策展引擎（`services/discover-curator.ts`）+ `idx_credits_role_media` 覆盖索引 + 贝叶斯 `sortCanonical()` 排序 + `GET /api/discover/collections/:slug`（14 类 slug，时间轴按年代均衡抽取，只读模式隐藏私人状态，`pnpm test` 44/44 通过）
- [x] 重塑 `/discover` 六大无框模块：`DiscoverDailyHero`（GPU 光丝进度 + H5 轴锁滑动）、`DiscoverBentoGrid`（全出血三联海报羽化拼贴主卡）、`DiscoverStudioStage`（厂牌放映厅 + 全部厂牌抽屉）、`DiscoverEraRail`（影史年代光轨）、`DiscoverPeopleHub`（大师导演 / 黄金搭档 / 银幕常客 + H5 无边线全出血 `vaul` 抽屉）
- [x] 新增懒加载专刊详情页 `DiscoverCollectionPage` 与 `CollectionChronicleTimeline`，统一 `/media/:id`、`/discover/collection/:slug`、`/people/:id` 三类详情页移动端沉浸 Hero 尺度（`min-h-[calc(100dvh-116px)]`）
- [x] 时间轴叙事深化与全站防闪烁收口（2027-01-02）：`CinemaImage` 常驻 GPU 过渡 + `keepPreviousImage`、三大奖 `displayedYear` / 历届速览 `AnimatePresence` / 全站 `keepPreviousData` 与 `<LayoutGroup>` 隔离；`GET /api/discover?exclude=...` 放宽抽样池实现 3 张轮播整组换期；新建独立复用右侧光学时间轴缩略器 `ChronicleScrubber`（密度刻度、磁吸波浪、H5 防遮挡浮标与淡隐、`rAF` 节流）；专刊页落地三版式自动路由（A 双人创作弧线画卷 / B 年度主角 1+N 胶片带 / C 长跨度十年分章与缩略器自动展开联动）、单行吸顶轻工具栏（过滤胶囊 / 正倒序 / 「本专刊今晚抽一部」 / 视图切换）与后端轻量批量 `awardsByMediaId`（严格 `(tmdb_id, media_type)` 匹配且向后兼容旧后端）；全量 `pnpm test`（44/44）、`pnpm typecheck`、`pnpm build` 与 PC/iPad/H5 多端 E2E 通过

## Phase 5.12：片单升级与极简多端个人账号 / 影迷档案（已完成，2027-01-02）
- [x] **物理分库与权限底座**：`data/cinebox.db` + `ATTACH DATABASE ... AS userdata`（`data/user_data.db`，7 张精简表，全量 `(tmdb_id, media_type)` 业务键防重建漂移，移除 `progress_text`，`sync-to-server.mjs` 隔离不碰 `user_data.db*`）；拆分 `catalogReadOnly` 与用户角色正交权限矩阵（`READ_ONLY_MODE=true` 下登录用户可写个人片单/档案、`admin` 可管 `/api/auth/admin/*`，公共库运维严格 `403` 且跳过 `snowball_recommend` 入队）；`scrypt` + 低频滑动续期会话 + 双维限流 + CORS/CSRF 收紧 + 首启 `admin`（`ADMIN_INIT_*` / `pnpm admin:init` / 受控 `/api/auth/setup`）与历史数据无损迁移
- [x] **按需登录流与全站 `QuickListPopover`**：移除全局 `AuthGate`，升级 `AppContext`（`userScope` / `requireAuth` 自动续接 / 切号三层原子清缓存 + `clearPreloadedRoutes()`）；落地无框暗黑 `AuthModal`、PC Radix Popover Portal + H5 无 `border-t` `vaul` 抽屉的 `QuickListPopover`（修复 `<button>` 嵌套 `<Link>` 拦截 Radix Trigger 展开的问题并优化评分单条 Toast）
- [x] **`/lists` 片单重塑与 `/lists/collections/:id` 合集详情**：未登录零 `/api/lists` 请求暗场空态、`Outfit` 统计（条件展示在追）、5 子标签 `layoutId` 滑块、统一无框筛选条、6/3 列 `2:3` 海报墙（悬停 3 动作无 `backdrop-blur`）、按 `YYYY · MM` 分组的观影日志、0–3+ 部 Folio 拼贴合集卡、合集详情与指定合集随机抽片
- [x] **`/profile` 影迷档案与站长邀请码管理**：后端 `/api/profile/*`（统计、四部挚爱、品味光谱、常看导演、多端会话剔除、`<= 2MB` JSON 导出/导入）；前端全出血 `.cinema-scrim-mask` 头图、移动端 2×2 里程碑、编辑弹窗、`AdminInvitesCard`（公网只读态同样可用，仅读写态 `admin` 可开 `SettingsDrawer`）
- [x] **验证**：全量 `pnpm typecheck`、`pnpm test`（51/51）与 `pnpm build` 通过，PC `1440×900` / iPad `1024×768` / H5 `390×844` 读写与 `READ_ONLY_MODE=true` 双模式浏览器 E2E 验收通过

## Phase 6：公网安全防护、日志监控与合规加固（规划中）
> 详细方案见 [SECURITY_AND_COMPLIANCE_PLAN.md](SECURITY_AND_COMPLIANCE_PLAN.md)
- [ ] P0：收紧源站端口（`127.0.0.1:3456` + 防火墙关 `3456`）、开启 Caddy JSON 访问日志与轮转、轻量日志统计/告警脚本、同步前保留历史 DB 快照
- [ ] P1：扫描路径拦截与安全响应头、`/api/*` 与 `/media/*` 限流、`fail2ban` 联动、`robots.txt`、页脚备案/免责配置与公网条目过滤
- [ ] P2：评估接入腾讯云 EdgeOne / CDN 与非 root 进程权限隔离
