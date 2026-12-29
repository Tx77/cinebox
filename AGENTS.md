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
  - `data/`：唯一持久化目录（`cinebox.db`、`config.json`、`media/`），已被 `.gitignore` 忽略（仅保留 `.gitkeep`）。
  - `cinebox-design-refs/`：已确认的设计参考图 `01~04.jpg` 与 `README.md`。
  - `docs/`：`DATABASE_AND_API.md`、`LOCAL_GUIDE.md`、`CURATED_IDEAS.md`、`SECURITY_AND_COMPLIANCE_PLAN.md`、`ROADMAP.md`、`design-specs/oscars/`（奥斯卡 30 年典藏专题规范、参考图与 SVG 资产）、`design-specs/emmys/`（艾美奖专题定稿规范、参考图与原子 SVG 资产）、`design-specs/golden-globes/`（金球奖前期设计规划）。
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
   - **平台归属三层梯度**：详情页同时分栏展示「`出品方` / `出品 / 首播` + 可点击 `流媒体`」；首页 16:9 卡使用克制小标签；2:3 海报墙仅左上角低对比流媒体微标（筛选某平台时优先显示命中平台）；`max` 统一写全称 **`HBO Max`**。`ProviderBadge` 与长列表/海报卡片**禁用实时 `backdrop-filter` / `backdrop-blur`**（统一使用半透明 `#0B0C10` 深底 + 细 `ring-1`）。
   - **比例严格区分**：Hero、推荐行、追更行、考古行、预告缩略图统一 `16:9`；Top 10、分类海报墙（PC 6 列 / 移动端 3 列）、相似推荐、影人作品墙统一 `2:3`；演职员竖版头像配 `object-cover object-top`。
   - **不伪造缺失元数据**：无评分/无平台/无出品方时直接隐藏对应徽章；不展示虚假 `4K HDR` 或预告时长。
   - **无框卡片与克制阴影高亮**：全站及所有奖项专题卡片（奥斯卡/艾美奖/金球奖）严禁使用 `border` / `hover:border-*` 作为卡片描边或联动高亮框（防止 `overflow-hidden rounded-*` 与缩放图片在圆角拐角处出现亚像素断层与廉价框线）；统一使用无边框 + 克制双层 `box-shadow` + 轻上浮 `-translate-y-1` + 非命中项 `opacity-45`。
   - **全站互斥切换缓移动画统一**：凡同组互斥切换控件（顶栏导航、奖项主体切换、视图切换、分类/标签/年代胶囊、赛道/年份指示、抽屉届次切换、移动端分段器）必须统一使用 `motion/react` 的 `layoutId` + `TAB_SPRING` 弹簧缓移指示器（每组全局唯一 `layoutId`，按钮加 `relative`，文字与图标加 `relative z-10`），严禁混用硬切。
   - **移动端 `vaul` 底部抽屉与 Hero 蒙层防边线红线**：严禁在 `rounded-t-3xl` / `rounded-t-[28px]` 底部抽屉上写单边 `border-t`（圆角拐角必然产生尖锐畸变亮线）；统一使用 `isolate overflow-hidden shadow-[0_-18px_52px_rgba(0,0,0,0.86)] [transform:translateZ(0)]` 与 `Overlay z-[90] / Content z-[91]`（稳定覆盖 `z-50` 顶底栏）；含顶部剧照的抽屉必须让剧照全出血贴合顶部圆角、拖拽把手（`pointer-events-none`）悬浮在顶层渐变蒙层上，且剧照底层必须使用 `maskImage` 底部透明渐隐 + `bottom-1` 缓冲杜绝底边 1px 亮缝。
   - **Portal 与 `vaul` 叠层交互红线**：`TrailerModal` 必须通过 `createPortal(..., document.body)` 挂载于 `z-[130]` 并带 `pointer-events-auto`（Toast 栈 `z-[140]`），且监听 `location.key` 变化在移动端返回时自动关闭；移动端 `vaul` `Drawer.Root` **严禁在打开态动态切换 `modal` 属性**（会触发 Radix Dialog React `#300` hook 数量崩溃），应保持 `modal` 静态不变并通过 `dismissible={!trailerItem}` + `onPointerDownOutside` / `onInteractOutside` / `onFocusOutside` / `onEscapeKeyDown` 守卫让位给上层弹窗。
   - **无损性能优化红线**：优化切换或渲染性能时**不得砍掉既有动画/功能**；优先使用 `<LayoutGroup id="pc-nav">` 隔离顶栏 `layoutId` 投影、导航悬停/聚焦预加载 JS 分包与默认 TanStack Query 数据、`staleTime: 5m / gcTime: 30m`、`DetailPage` `placeholderData` 兼容 `InfiniteData` 缓存、`DiscoverPage` 微缩海报改用轻量 `<img>` + `content-visibility: auto`，以及 `TrailerLounge` 视口触发大图预载。
7. **非 HTTPS 局域网剪贴板兼容**：复制功能必须走 `copyTextSafe()`（含 `execCommand('copy')` 降级）。

## 5. 当前进度
- **Phase 1 ~ Phase 5.5 已完成并上线**（全栈骨架与 SQLite 覆盖索引加固、AI 文案精修与持久化 `jobs` 优先级队列、Web PWA 与 PC 一键桌面启动、OMDb/MDBList 多源评分与全局配额防封、公网只读展示 `READ_ONLY_MODE`、第三 Tab「专题」策展中心 `/discover`、首页「今日放映大厅」升级与全站无框丝滑动效/`CinemaLoader` 打磨、正式域名 `https://cinebox.neoqiqi.com` Caddy 自动 HTTPS 上线，且 `scripts/cinebox-desktop.ps1` 默认开启 `AUTO_CLOUD_SYNC=true` 扩库后自动推云）。
- **Phase 5.8（已完成）**：奥斯卡 30 年典藏专题（`/discover/awards`），包含 1996–2026（第 68–98 届，3,103 条去重记录）静态底库与幂等导入、每年 3 月自动追新（Wikidata SPARQL + Wikipedia/OpenAI 兜底 + `awards_media_sync` 独立队列）、香槟金暗夜光学精密组件、专属档案抽屉、影人 30 年冲奥轨迹弧线、策展标签筛选与详情/影人页月桂微标反向联动；已完成上线前性能优化（奥斯卡 `Outfit` + 裁剪版 `Noto Sans SC` 仅保留简体分片随路由懒加载、6 个二级页面 `React.lazy` 分包、Hono `compress()` gzip 响应与 SPA HTML `no-cache`、`resolveMediaUrl` 尺寸档位补全）；详见 `docs/design-specs/oscars/oscars-feature-spec.md`。
- **多奖项底层重构（已完成，2026-12-29）**：已完成 `oscars` / `emmys` / `golden_globes` 共享注册表（`AWARD_BODY_META`）、SQLite 三表 `CHECK` 无损迁移及 `track`/`network`/`season_number` 字段、后端路由与服务去硬编码（含 TV/电影联合去重与 `awardsByBody`）、`[data-award-theme]` 语义换肤（含 5 处 Portal 透传及 `AwardBodyIcon` 统一徽标）与详情/影人页 `?body=` 回跳（`pnpm test` 31/31 通过）。
- **Phase 5.9（已完成并上线，2026-12-29）**：艾美奖典藏专题（`/discover/awards?body=emmys`），包含 1996–2026（第 48–78 届，4,380 条去重记录）离线校验静态底库（赛季归属年规避罢工冲突、标准化 `network`、全量简体中文片名对齐）、每年 9 月窗口追新（Wikidata `P4983` + Wikipedia/OpenAI 兜底，`pickBestEmmyTvCandidate()` 防止未来重拍剧 TMDB 错配并保留可选 `seasonNumber`）、暖钛银主题（`#F4F0E8` / `#DBD6CB` / `#9E9990`，观众缘 `#9BA7B8`）、斜切三屏 Hero、电视网获奖比例条与统一三赛道（`01 剧情 / 02 喜剧 / 03 限定剧`）自动轮播分栏展台（无 `04 工艺` 条件 Tab，全部工艺赢家默认在下方全展开）、基于 `tv_seasons` 与艾美官方资格窗口（`(Y-1)-06-01 ~ Y-05-31`）精准匹配的参评季号与播映年（`第 N 季 · YYYY`）、共用的 4 章节均衡年鉴档案抽屉、居中无边框 6 列一屏历届目录弹窗（奥斯卡共用）、自然编辑文案清理与 `DiscoverPage` 多奖项入口；已完成移动端 `vaul` + `TrailerModal` Portal 叠层关闭修复与全站无损性能优化（保留全部原动画，`pnpm test` 37/37 通过）；同步升级每日自动扩库优先级为 **奥斯卡 → 金球奖 → 艾美奖 → 12 维度常规扩库**（缺失奖项不受 `maxLibraryItems` 阻断，常规维度仍受上限约束）；详见 `docs/design-specs/emmys/emmys-feature-spec.md`。
- **Phase 5.10（前期规划中）**：金球奖双介质专题前期设计与品类草案已就绪，见 `docs/design-specs/golden-globes/golden-globes-feature-spec.md`。
- **Phase 6（规划中）**：公网安全防护、Caddy 日志统计告警与法律合规加固，详见 `docs/SECURITY_AND_COMPLIANCE_PLAN.md` 与 `docs/ROADMAP.md`。
