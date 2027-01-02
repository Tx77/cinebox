# AGENTS.md — Cinebox 开发指南与协作规范

欢迎来到 **Cinebox**（本地多端私人影视聚合媒体库）。新加入的 Agent 在修改代码前请先通读本文件。

## 1. 项目定位与边界
- **定位**：高质感、暗黑影院美学、支持局域网多端访问（未来迁移腾讯云 + 域名）的个人电影/剧集聚合媒体库。
- **红线边界**：**严禁**加入视频播放源、磁力链接抓取、网盘解析或任何下载功能。仅做资料聚合、评分对比、预告观看（YouTube 嵌入）、个人片单记录与外部快捷跳转。

## 2. 技术栈与目录结构
- **Monorepo**：`pnpm` workspaces + 全栈 TypeScript（Node `v24.21.0`）
- **核心目录**：
  - `packages/shared/`：前后端共享 DTO 类型、统一 Movie/TV Genre 映射表、流媒体平台定义、磁吸年份刻度档位、链接解析工具。
  - `apps/server/`：**Hono + Node 内置 `node:sqlite` (`DatabaseSync`) + `sharp` + `blurhash` + `node-cron` + `undici` / `fetch-socks` + `qrcode`**。
  - `apps/web/`：**React 19 + Vite 6 + Tailwind CSS v4 + React Router v7 + TanStack Query v5 + `@radix-ui/react-select` + `motion/react` + `vaul` + `embla-carousel-react` + `blurhash` + `lucide-react`**。
  - `data/`：唯一持久化目录（`cinebox.db`、`user_data.db`、`config.json`、`media/`），已被 `.gitignore` 忽略（仅保留 `.gitkeep`）。
  - `docs/`：`DATABASE_AND_API.md`、`LOCAL_GUIDE.md`、`SECURITY_AND_COMPLIANCE_PLAN.md`、`ROADMAP.md`。
  - `.agents/skills/`：项目级技能（`cinebox-ui-rules`、`cinebox-dev`）。

## 3. 常用命令（Windows PowerShell 5.1）
> 注意：PowerShell 5.1 禁止使用 `&&`，请使用 `;` 并检查 `$LASTEXITCODE`。

```powershell
pnpm install       # 安装工作区依赖
pnpm dev           # 同时启动后端 (3456) 与 Vite 前端 (5173，代理 /api 和 /media)
pnpm typecheck     # 全仓库 TypeScript 类型检查
pnpm build         # 依次构建 shared -> server -> web
pnpm test          # 运行后端 node --test 集成测试
pnpm start         # 生产单端口模式：由 Hono 直接托管 apps/web/dist，监听 0.0.0.0:3456
```

## 4. 关键架构与视觉红线（不可违背）
1. **单真源持久化**：所有状态写入 `data/`，禁止在代码中硬编码局域网 IP、API Key 或密码。
2. **SQLite 规范与大容量索引**：
   - 使用 `node:sqlite` (`DatabaseSync`)，无内置 `.transaction()`，多步写入必须用 `withTransaction(db, fn)`；
   - FTS5 `trigram` 仅对去空格后长度 `>= 3` 的查询启用，短词回退 `LIKE`；
   - 评分筛选/排序走预计算索引列 `effective_rating`（`idx_media_effective_rating` / `idx_media_type_effective_rating`）；氛围标签走关联表 `media_vibe_tags`（`idx_vibe_tag_media`）；国家/地区筛选走 `idx_media_origin_country`；出品方/首播台存 `studios_json`。
3. **跨电影/剧集 Genre 归一化**：禁止用 TMDB 原始中文字符串直接筛选；入库时必须通过 `@cinebox/shared` 的 `normalizeTmdbGenres()` 映射到统一 `genre_key` 写入 `media_genres`。
4. **SPA 深链防遮蔽**：`/media/*` 静态缓存路由必须将纯数字路径（如 `/media/49`）透传给 `index.html`，不得返回 404。
5. **Tailwind v4 / Radix 避坑红线**：
   - Tailwind v4 编译产物中 `.relative` 可能排在 `.absolute` 后；封装容器（如 `CinemaImage`）若外部已传 `absolute` 或 `fixed`，严禁再拼 `relative`；
   - Tailwind v4 将 `scale-*` / `translate-*` 编译为独立 CSS 属性（非 `transform`），因此卡片与图片过渡必须使用 `.cinema-card-motion` / `.cinema-img-motion` 或显式包含 `scale,translate` 的 `transition-[...]`，避免 `transition-[transform,...]` 导致缩放生硬；
   - `index.css` 必须保留 `html { scrollbar-gutter: stable; }`、`html, body { overflow-x: clip; }`（**禁用 `overflow-x: hidden`**，否则会破坏 `position: sticky` 吸顶光轨）与 `html body[data-scroll-locked]` 高优先级清零规则，防止 `@radix-ui/react-select` / `vaul` 打开时触发页面横向收缩；全屏/侧边抽屉须经 Portal 挂载，避免被路由容器的 `transform` 劫持 `fixed` 定位。
6. **视觉与信息架构红线**（详见 `.agents/skills/cinebox-ui-rules/SKILL.md`）：
   - 主背景 `#0B0C10`，纯白主按钮，克制边缘微光，无高饱和花哨角标。
   - **PC 与移动端统一 4 入口导航**：PC 贴顶透明渐变导航栏（滚动后深色毛玻璃）展示 `首页 / 片库 / 专题 / 片单`，**严禁底部悬浮 Dock**；`/movies`、`/tv` 重定向至 `/catalog?type=movie|tv`，`/people` 重定向至 `/discover?focus=masters`。
   - **首页「全部 →」统一走专题筛选**：`trending`、`top_rated`、`archaeology` 分别跳转 `/catalog?section=...`，在追跳转 `/lists?tab=watching`。
   - **严禁原生 `<select>` 与纯文字表格索引视图**：下拉一律复用 `CinemaSelect`（Radix），类型筛选使用无边框暗玻璃胶囊 + 纯白弹簧滑块。
   - **平台归属三层梯度**：详情页同时分栏展示「`出品方` / `出品 / 首播` + 可点击 `流媒体`」；首页 16:9 卡使用克制小标签；2:3 海报墙仅左上角低对比流媒体微标（筛选某平台时优先显示命中平台）；`max` 统一写全称 **`HBO Max`**。`ProviderBadge` 与长列表/海报卡片**禁用实时 `backdrop-filter` / `backdrop-blur`**（`prominent` 档位保留细 `ring-1`，卡片内 `card`/`subtle` 及各类角标/分类胶囊/圆形箭头按钮统一无框 `#0B0C10`/白半透明实底，杜绝小圆角 `ring-1` 锯齿）。
   - **比例严格区分**：Hero、推荐行、追更行、考古行、预告缩略图统一 `16:9`；Top 10、分类海报墙（PC 6 列 / 移动端 3 列）、相似推荐、影人作品墙统一 `2:3`；演职员竖版头像配 `object-cover object-top`。
   - **不伪造缺失元数据**：无评分/无平台/无出品方时直接隐藏对应徽章；不展示虚假 `4K HDR` 或预告时长。
   - **无框卡片与克制阴影高亮**：全站及所有奖项专题卡片（奥斯卡/艾美奖/金球奖）严禁使用 `border` / `hover:border-*` 作为卡片描边或联动高亮框（防止 `overflow-hidden rounded-*` 与缩放图片在圆角拐角处出现亚像素断层与廉价框线）；统一使用无边框 + 克制双层 `box-shadow`（深暗部投影 + 贴边轻微光晕，禁止过宽外溢柔光干扰相邻卡片）+ 轻上浮 `-translate-y-1` + 非命中项 `opacity-45`。
   - **Skia 圆角暗渐变防亮弧与防锯齿红线**：`.cinema-card-motion` 保留 `isolation: isolate; transform: translateZ(0); backface-visibility: hidden;`；所有底部叠加暗色渐变蒙层的卡片必须将底图包裹在 `.cinema-scrim-mask`（16:9/16:10/Stage，`56%→88%` 透明渐隐）或 `.cinema-scrim-mask-tall`（3:4/2:3，`66%→90%` 透明渐隐）内，使底图在底部 `border-radius` 弧线之前 `alpha` 归零（彻底根治 Chromium/Skia 亮底/黄底图 `c*(1-c)*IMG` 圆角漏光白线）；卡片外层仅做 `-translate-y-1` 上浮（禁用外层 `scale` 与内图 `scale` 双重分数缩放），卡片内角标、分类胶囊、圆形箭头按钮与旋转微缩海报禁用 `ring-1`/`border`（旋转元素加 `[outline:1px_solid_transparent]` 防锯齿）。
   - **三专题 Hero 羽化接缝与联动延时红线**：`EmmyTriptychHero` 保持 `99deg` 斜切多层 CSS `mask-image` 渐隐 + 窄带 `blur(8px)` `opacity: 0.52` 羽化接缝（禁用 `clip-path`），`GlobeDualHero` 使用 `48px` 垂直重叠 + `56px` `blur(8px)` `opacity: 0.52` 羽化接缝；重叠外层 flex 面板严禁设置 `contain`/`isolate`/`mask-image`/实色背景，以免形成 backdrop root 阻断跨面板模糊采样。三专题跨卡片高亮联动统一走 `useDelayedSpotlight(500, 80)`（`0.5s` 延时激活 + `80ms` 离开防闪），列表行本身 hover 滑块保持即时反馈。
   - **奖项专题字体与字号硬性红线（对标奥斯卡已验证可读体系）**：
     - 字体：`Outfit`（数字/英文）+ `Noto Sans SC`（中文），数字统一 `tabular-nums`（`.awards-typography`）；
     - 字号底线：奖项专题正文、奖项名称、出品方/平台、筛选标签、获奖数、卡片副标题一律 **`>= 13px`（`text-[13px]` / `text-sm`）**，仅极次要角标允许 `12px`（`text-xs`），**严禁在奖项专题正文与关键数据中使用 `10px` / `11px`**；
     - 标题层级：区块主标题 `text-2xl md:text-[28px] xl:text-[32px]`，卡片主标题 `text-base xl:text-[18px]`（宽卡 `text-lg xl:text-[20px]`），Hero 主标题与届次数字对标奥斯卡 `AwardsPage.tsx`（届次 `text-[clamp(2.85rem,4.8vw,5.25rem)]`、主标题 `text-[clamp(2rem,3.6vw,3.75rem)]`）。
     - 分类译名规范：金球奖 Musical or Comedy 统一译为 **`音乐 / 喜剧`**（品类全称如 `音乐/喜剧类最佳影片`、`音乐/喜剧类最佳剧集`、`音乐/喜剧类最佳男主角`、`音乐/喜剧类最佳女主角`），严禁生造「音喜 / 音喜类 / 音喜片」。
   - **全站互斥切换缓移动画统一**：凡同组互斥切换控件（顶栏导航、奖项主体切换、视图切换、分类/标签/年代胶囊、赛道/年份指示、抽屉届次切换、移动端分段器）必须统一使用 `motion/react` 的 `layoutId` + `TAB_SPRING` 弹簧缓移指示器（每组全局唯一 `layoutId`，按钮加 `relative`，文字与图标加 `relative z-10`），严禁混用硬切。
   - **移动端 `vaul` 底部抽屉与 Hero 蒙层防边线红线**：严禁在 `rounded-t-3xl` / `rounded-t-[28px]` 底部抽屉上写单边 `border-t`（圆角拐角必然产生尖锐畸变亮线）；统一使用 `isolate overflow-hidden shadow-[0_-18px_52px_rgba(0,0,0,0.86)] [transform:translateZ(0)]` 与 `Overlay z-[90] / Content z-[91]`（稳定覆盖 `z-50` 顶底栏）；含顶部剧照的抽屉必须让剧照全出血贴合顶部圆角、拖拽把手（`pointer-events-none`）悬浮在顶层渐变蒙层上，且剧照底层必须使用 `maskImage` 底部透明渐隐 + `bottom-1` 缓冲杜绝底边 1px 亮缝。
   - **Portal 与 `vaul` 叠层交互红线**：`TrailerModal` 必须通过 `createPortal(..., document.body)` 挂载于 `z-[130]` 并带 `pointer-events-auto`（Toast 栈 `z-[140]`），且监听 `location.key` 变化在移动端返回时自动关闭；移动端 `vaul` `Drawer.Root` **严禁在打开态动态切换 `modal` 属性**（会触发 Radix Dialog React `#300` hook 数量崩溃），应保持 `modal` 静态不变并通过 `dismissible={!trailerItem}` + `onPointerDownOutside` / `onInteractOutside` / `onFocusOutside` / `onEscapeKeyDown` 守卫让位给上层弹窗。
   - **无损性能优化红线**：优化切换或渲染性能时**不得砍掉既有动画/功能**；优先使用 `<LayoutGroup id="pc-nav">` 隔离顶栏 `layoutId` 投影、导航悬停/聚焦预加载 JS 分包与默认 TanStack Query 数据、`staleTime: 5m / gcTime: 30m`、`DetailPage` `placeholderData` 兼容 `InfiniteData` 缓存、`DiscoverPage` 微缩海报改用轻量 `<img>` + `content-visibility: auto`，以及 `TrailerLounge` 视口触发大图预载。
7. **非 HTTPS 局域网剪贴板兼容**：复制功能必须走 `copyTextSafe()`（含 `execCommand('copy')` 降级）。

## 5. 自治执行与数据准确性规范
- **定稿任务分阶段连续自治推进（强制流程）**：方案与阶段拆分确认后，Agent 必须按既定阶段顺序**连续自治执行到底，禁止在阶段间停下反复请示**：
  1. **逐阶段自检与 E2E 闭环**：每完成一个阶段，必须立即执行该阶段的工程校验（`pnpm typecheck`、`pnpm test`、`pnpm build`）与**真实浏览器多端 E2E 测试**（覆盖 PC `1440×900`、iPad `1024×768`、H5 `390×844`，校验 0 console error、无破图、无闪烁、核心交互与只读/读写分支闭环）；发现问题就地修复并复测通过后再自动进入下一阶段；
  2. **人工介入边界**：仅在遇到必须人工介入的真实阻塞（密钥/登录/外部代理故障/无法自动消歧的语义冲突/物理设备不可达）时暂停询问用户；
  3. **收尾保留开发环境**：全部阶段完成并通过最终 E2E 验收后，关闭仅用于测试的临时辅助进程，但**保持供用户验收的开发环境持续运行**（Mac 代理直连 PC 后端模式保持 `pnpm dev:web` 在 `http://localhost:5173`，本地全栈模式保持 `pnpm dev` 或 `pnpm start`），并在最终汇报中附上可直接访问的验证地址与改动摘要。
- **新开 Session 自动接力**：当用户要求新开 Session 推进已定稿任务时，优先使用 `conversations` 技能创建关联当前项目的新会话，并在初始指令中传入规范路径、自治执行要求与硬性自检门禁。
- **奖项数据与分类准确性硬性红线**：所有奖项专题（奥斯卡 / 艾美奖 / 金球奖）一律遵循「**按历史真实设立年份收录对应分类**」原则（某年官方实际颁了哪些影视分类就真实收录哪些分类，不人为删减真实奖项、也不向未设立年份补假空槽）；**数据准确性与分类准确性为不可妥协的硬性条件**，所有底库与追新数据必须通过离线核验（电影/剧集介质消歧、年份防错配、去重、官方获奖者逐年核对与简体中文片名对齐）。

## 6. 当前进度
- **Phase 1 ~ Phase 5.5 已完成并上线**（全栈骨架与 SQLite 覆盖索引加固、AI 文案精修与持久化 `jobs` 优先级队列、Web PWA 与 PC 一键桌面启动、OMDb/MDBList 多源评分与全局配额防封、公网只读展示 `READ_ONLY_MODE`、第三 Tab「专题」策展中心 `/discover`、首页「今日放映大厅」升级与全站无框丝滑动效/`CinemaLoader` 打磨、正式域名 `https://cinebox.neoqiqi.com` Caddy 自动 HTTPS 上线，且 `scripts/cinebox-desktop.ps1` 默认开启 `AUTO_CLOUD_SYNC=true` 扩库后自动推云）。
- **Phase 5.8（已完成）**：奥斯卡典藏专题（`/discover/awards`），现已扩展为 1970–2026（第 42–98 届，57 届）静态底库与幂等导入（保留 1996–2026 已校验底库并经离线脚本 `scripts/build-awards-seed.mjs` 扩展至 1970，支持后续继续扩展至首届）、每年 3 月自动追新（Wikidata SPARQL + Wikipedia/OpenAI 兜底 + `awards_media_sync` 独立队列）、香槟金暗夜光学精密组件、专属档案抽屉、影人获奖轨迹弧线（智能保留全部获奖节点）、策展标签筛选与详情/影人页月桂微标反向联动；已完成上线前性能优化（奥斯卡 `Outfit` + 裁剪版 `Noto Sans SC` 仅保留简体分片随路由懒加载、6 个二级页面 `React.lazy` 分包、Hono `compress()` gzip 响应与 SPA HTML `no-cache`、`resolveMediaUrl` 尺寸档位补全）。
- **多奖项底层重构（已完成，2026-12-29）**：已完成 `oscars` / `emmys` / `golden_globes` 共享注册表（`AWARD_BODY_META`）、SQLite 三表 `CHECK` 无损迁移及 `track`/`network`/`season_number` 字段、后端路由与服务去硬编码（含 TV/电影联合去重与 `awardsByBody`）、`[data-award-theme]` 语义换肤（含 5 处 Portal 透传及 `AwardBodyIcon` 统一徽标）与详情/影人页 `?body=` 回跳（`pnpm test` 31/31 通过）。
- **Phase 5.9（已完成并上线，2026-12-29）**：艾美奖典藏专题（`/discover/awards?body=emmys`），包含 1996–2026（第 48–78 届，4,380 条去重记录）离线校验静态底库（赛季归属年规避罢工冲突、标准化 `network`、全量简体中文片名对齐）、每年 9 月窗口追新（Wikidata `P4983` + Wikipedia/OpenAI 兜底，`pickBestEmmyTvCandidate()` 防止未来重拍剧 TMDB 错配并保留可选 `seasonNumber`）、暖钛银主题（`#F4F0E8` / `#DBD6CB` / `#9E9990`，观众缘 `#9BA7B8`）、斜切三屏 Hero、电视网获奖比例条与统一三赛道（`01 剧情 / 02 喜剧 / 03 限定剧`）自动轮播分栏展台（无 `04 工艺` 条件 Tab，全部工艺赢家默认在下方全展开）、基于 `tv_seasons` 与艾美官方资格窗口（`(Y-1)-06-01 ~ Y-05-31`）精准匹配的参评季号与播映年（`第 N 季 · YYYY`）、共用的 4 章节均衡年鉴档案抽屉、居中无边框 6 列一屏历届目录弹窗（奥斯卡共用）、自然编辑文案清理与 `DiscoverPage` 多奖项入口；已完成移动端 `vaul` + `TrailerModal` Portal 叠层关闭修复与全站无损性能优化（保留全部原动画，`pnpm test` 37/37 通过）；同步升级每日自动扩库为 **常规 12 维度优先 → 当日剩余 TMDB 额度（预留 60 次交互额度）持续补齐三大奖（奥斯卡 → 金球奖 → 艾美奖）**，缺失奖项不受 `expandBatchSize` 与 `maxLibraryItems` 阻断，常规维度仍受上限约束；三大奖静态底库均已支持 1970–2026（`scripts/build-awards-seed.mjs` 可继续向前扩展至首届，启动时通过 `needsAwardSeedImport()` 自动幂等补导更早区间）。
- **Phase 5.10（已完成并上线，2026-12-29）**：金球奖双介质典藏专题（`/discover/awards?body=golden_globes`），包含 1996–2026（第 53–83 届，4,001 条去重记录，`4,007/4,007` 100% TMDB ID 匹配、零异常年份、按历史真实设立年份收录：`best_animated_feature` 2007+、`cinematic_box_office` 与 `best_tv_standup_comedy` 2024+、完整保留 2023 第 80 届拆分双剧集男女配角及 1999 并列赢家、官方发行方/标准化 `network` 与简体中文片名对齐）、每年 1 月 1–20 日自动追新（Wikidata `P4947`/`P4983` 双属性 + Wikipedia/OpenAI 兜底）、垂直双半球对映主舞台（`GlobeDualHero`：`01 · 电影` / `02 · 剧集` + 轻盈羽化模糊接缝）、12 列全出血展台工作台（`GlobeGalaWorkbench`：通栏 5 阶玫瑰古铜出品/平台光条 + 按需显示的同年奥斯卡重合胶囊 + 左 8 全出血剧照展台与玫瑰古铜 `ApertureDial` / 右 4 无边框 16:9 缩略图目录 + 独立局部介质切换且统一 `5 列` 3:4 肖像廊与剧集 3 项大奖 `16:9` 宽卡）、三专题 H5 全出血无字剧照满屏首屏与极简底线轨道切换条、历届目录弹窗双头奖预览、抽屉跨奖直达胶囊（电影同年 `oscars` / 剧集放宽 `year-1, year` `emmys`）与全链路 `mediaType` 显式透传；并完成 **三大奖项入口重构与全站卡片精修**：共享后端 `buildAwardsShowcase()` 聚合接入 `/api/discover` 与 `/api/home`、`/discover` 三联巨幕典藏廊（`DiscoverAwardsTriptych`）与首页颁奖季典藏预览（`HomeAwardsShowcase`，按月份自动默认当季奖项）、艾美奖 `99deg` 斜切与金球奖双半球轻盈 `blur(8px)` `opacity: 0.52` 羽化模糊接缝、金球奖右侧列表标题提亮/首项截断修复（`relative` + `getBoundingClientRect()`）/弹簧 hover 滑块补回、三专题跨卡片 `0.5s` 延时联动（`useDelayedSpotlight`），以及全站 `.cinema-scrim-mask` / `.cinema-scrim-mask-tall` 根治 Skia 圆角暗渐变亮弧漏光与去锯齿优化。
- **Phase 5.11（已完成，2027-01-02）**：`/discover` 每日影院策展期刊与时间轴重构全量收口（里程碑 `A1–B2` + 阶段 1–3）：新增确定性按日策展引擎 `discover-curator.ts`、`idx_credits_role_media` 覆盖索引（4,801 部库 warm ~85ms）、贝叶斯 `sortCanonical()` 经典排序与 `GET /api/discover/collections/:slug`（14 类 slug，时间轴按年代均衡抽取，实测 31–69ms）；前端重塑 6 大无框模块（每日头条 Hero 含同步光丝进度与手机轴锁手势滑动、三联海报羽化拼贴 Bento 主卡、厂牌放映厅 + 全部厂牌抽屉、影史年代光轨、银幕造梦者含 H5 无边线全出血 `vaul` 搭档抽屉）及懒加载专刊页（`DiscoverCollectionPage`），三类详情页 H5 首屏统一 `min-h-[calc(100dvh-116px)]` 沉浸尺度；**阶段 1–3 完成**：全站防闪烁根治（`CinemaImage` 常驻 GPU 过渡 + `keepPreviousImage`、三大奖 `displayedYear` 稳定 key 与顶部微光、`OpticalYearRail` `AnimatePresence` 移至外层与预览图保留帧、`ChronicleFolioView`/`CatalogPage`/`OscarFilmDossierDrawer`/`DetailPage`/`DiscoverCollectionPage` `keepPreviousData` 与全站 `<LayoutGroup>` 隔离）、`GET /api/discover?exclude=...` 放宽抽样池实现 3 张轮播整组换期、独立复用右侧光学时间轴缩略器 `ChronicleScrubber`（密度刻度、磁吸波浪、`48px Outfit` 浮标、H5 边缘淡隐与防手指遮挡拖拽、`rAF` 节流与折叠年代联动展开）、专刊时间轴三版式自动路由（A 双人创作弧线画卷含 SVG 交互微弧线 / B 年度主角 1+N 胶片带 / C 长跨度十年分章 1+3 橱窗）与单行吸顶轻工具栏（「今晚抽一部」/ 过滤胶囊 / 正倒序同步 / 视图切换），后端单次批量查询 `awardsByMediaId`（严格 `(tmdb_id, media_type)` 匹配 `is_winner = 1` 且前端优雅兼容旧后端），以及 `apps/web/vite.config.ts` 新增 `VITE_API_TARGET` 远程代理与 `/media/:id` SPA 深链绕过支持。
- **Phase 5.12 · 片单升级与多端个人账号/影迷档案（已完成，2027-01-02）**：完成 Phase 1–4 全栈交付：物理分库 `data/cinebox.db` + `ATTACH DATABASE ... AS userdata`（`data/user_data.db`，7 张精简表，全量 `(tmdb_id, media_type)` 业务键防重建漂移，移除 `progress_text`，推云脚本隔离不触碰 `user_data.db*`）；正交权限矩阵拆分 `catalogReadOnly` 与用户角色（`READ_ONLY_MODE=true` 下登录用户可写个人片单/合集/档案、`admin` 可管 `/api/auth/admin/*`，公共片库运维严格 403 且跳过 `snowball_recommend` 入队）；`AuthModal`、`QuickListPopover`（PC Radix Popover Portal + H5 无 `border-t` `vaul` 抽屉；已将 `MediaCardPoster`/`ListsPosterCard` 的悬浮按钮移至 `<Link>` 同级解决 Radix Trigger 被 `e.preventDefault()` 拦截的问题并优化评分单条 Toast）、`AppContext` 三层原子清缓存隔离；重塑 `/lists`（`Outfit` 统计、5 子标签 `layoutId` 滑块、无框筛选条、6/3 列 `2:3` 海报墙、按月观影日志、0–3+ 部合集 Folio 拼贴、未登录零 `/api/lists` 请求空态）与 `/lists/collections/:id`（封面挑选/置顶/编辑/随机抽片）；新增 `/api/profile/*`（档案统计、品味光谱、常看导演、多端会话剔除、个人 JSON 导出/导入上限 `2MB`）与 `/profile`（氛围头图、移动端 2×2 里程碑、四部挚爱、编辑弹窗、设备会话管理、个人备份、`admin` 邀请码与注册策略卡，仅读写模式 `admin` 可开 `SettingsDrawer`）。全量 `pnpm typecheck`、`pnpm test`（51/51）与 `pnpm build` 通过，PC `1440×900` / iPad `1024×768` / H5 `390×844` 读写与 `READ_ONLY_MODE=true` 双模式浏览器 E2E 验收通过（0 console/4xx/5xx error）。
- **Phase 6（规划中）**：公网安全防护、Caddy 日志统计告警与法律合规加固，详见 `docs/SECURITY_AND_COMPLIANCE_PLAN.md` 与 `docs/ROADMAP.md`。
