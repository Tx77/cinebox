# Cinebox · 奥斯卡 30 年典藏专题（设计规范与技术架构方案）

> **文档状态**：已完成技术与设计评审并定稿（2026-12-29），可直接作为实现依据。  
> **存放路径**：`D:\Code\cinebox\docs\design-specs\oscars\`（配套 `refs/` 设计参考图与 `assets/` 定制 SVG 资产）。  
> **本期范围**：一期专注落地 **奥斯卡（Academy Awards）近 30 年典藏专题**；**艾美奖（Emmy Awards）** 仅在顶栏切换胶囊与数据库 Schema 中预留架构位（一期不做艾美奖 UI 与数据同步）。

---

## 0. 评审定稿与关键修订说明

在对照 Cinebox 现有代码（`migrations.ts`、`job-worker.ts`、`quota.ts`、`auth.ts`、`index.ts`、`Layout.tsx`、`index.css`）完成评审后，本规范已纳入以下修订：

1. **防重复唯一键与范式拆表**：`media_awards` 增加非空确定性 `dedupe_key` 消除 SQLite `NULL != NULL` 重复写入陷阱；`editorial_citation` 拆入独立表 `award_film_notes`；`media_items` 统一按 `(tmdb_id, media_type)` 联合关联；`people` 关联列名修正为 `tmdb_person_id`。
2. **历史基线与年度追新分治**：1996–2026（第 68–98 届）通过离线校验静态 JSON 种子幂等导入；2027+ 年度自动追新使用 Wikidata SPARQL（`P4947` / `P345` / `P4985`）优先 + Wikipedia/OpenAI 兜底，统一走 `fetchExternal(..., { proxyUrl })` 并附合规 Wikimedia `User-Agent`。
3. **调度与配额隔离**：`03:20` 错峰定时任务（位于 `04:00` 全库扩充之前）+ 接入 `index.ts` 开机补偿（45s/3m/8m）+ 新增独立 `JobType: 'awards_media_sync'`（受 `tmdb` 安全保留线保护，不消耗每日雪球配额）。
4. **视图去重与真实路由**：届次舞台收口为唯一三屏节奏（去掉 `refs/01~03` 重复的影片条）；详情出口路由修正为 `/media/:id`（未入库时隐藏）；抽屉通过 Portal 渲染并同步 `?film=<tmdbId>` 支持返回键关闭与直链分享。
5. **CSS 与移动端收口**：`index.css` 中 `html, body` 将 `overflow-x: hidden` 改为 `overflow-x: clip` 以保证 `position: sticky` 光轨生效；补齐完整移动端（4-Tab 底部栏）降级与 `vaul` 抽屉交互规范。

---

## 1. 产品定位与页面信息架构

### 1.1 定位：当代影院典藏馆（Timeless Cinema Gallery）
- **核心原则**：拒绝做成普通的“年份 + 列表”资料汇总页，也严格避免老式胶片放映机、胶片齿孔、做旧泛黄等拟物复古噱头，以及过时的纯黄进度条、圆点阵。
- **美学基调**：**暗夜光学精密仪器 × 当代影展年刊**（对标 Criterion Channel / Apple TV+ / Linear 2027 级质感），深度融入 Cinebox 现有的 `#0B0C10` 暗夜影院语言。
- **路由与入口**：保留现有全局 4 入口（`首页 / 片库 / 专题 / 片单`），在「专题」Tab（`/discover`）顶部提供显著入口进入 `/discover/awards`（或作为 `/discover` 内的沉浸式子专题路由）。
- **艾美奖预留位**：页面左上角暗夜玻璃胶囊保留 `奥斯卡 Oscars`（当前激活）与 `艾美奖 Emmys`（一期置灰并标注极轻的 `筹备中` 或 `Soon` 提示，不阻断整体对称结构）。

### 1.2 双平级视图结构（右上角胶囊切换）
1. **届次舞台（默认视图 · 年度颁奖礼全景特刊，严格收口为唯一三屏节奏）**：
   - **第一屏 · 全幅无边界主舞台（参考 `refs/01-oscars-hero-stage.jpg`）**：完整保留高冲击力的最佳影片全幅暗化剧照、建筑感轻盈届次数字（如 `97th · 2025`）、年度一句话策展定调、多源评分微标、白底胶囊 CTA（`展开奥斯卡档案`）与预告片入口，以及下方极简**磁吸光轨年份时间轴**（*注意：移除 `refs/01` 底部重复的 5 卡列表，由第二、三屏唯一承载*）。
   - **第二屏 · 年度策展非对称主展台 + 队列（参考 `refs/02-oscars-editorial-stage.jpg`）**：页面向下滚动后，时间轴自动**吸顶**为 `sticky top-16 z-40` 的导航栏下方极细毛玻璃光轨（右侧附 Radix `30年速览` Popover 跳板）。主内容区打破等宽网格，采用 **左 65% 当前选中影片策展大展台 + 右 35% 本届获奖影片队列**（*注意：移除 `refs/03` 顶部重复的一排 6 张获奖海报*）。点选右侧任意获奖影片，左侧大展台无缝切换成该片的剧照、战绩表盘、策展短评与核心口碑，**无需跳出页面即可逛完当年所有获奖片**。
   - **第三屏 · 导演表演殿堂 + 视听工艺奖项（参考 `refs/03-oscars-lower-honors.jpg`）**：
     - 导演与表演荣誉：固定 5 张 `3:4` 影人肖像卡（`object-cover object-top`；`people` 表缺头像时降级姓名首字徽章），覆盖最佳导演、男主、女主、男配、女配。
     - 视听与工艺奖项：宽幅暗夜剧照横卡（左暗化 `16:9` 剧照、右奖项/片名/获奖人），覆盖特色长片（国际影片、动画长片、纪录长片）、剧本剪辑与视听工艺（摄影、配乐、视效、美术、服装、音效、化妆等）。
     - **双向聚光灯联动**：悬停或选中任意影片时（区分 `selectedFilmTmdbId` 锁定与 `hoveredFilmTmdbId` 60ms 离开防抖），下方对应奖项卡片同步亮起香槟金微光描边并微幅上浮，其余卡片柔和退暗至 `opacity: 0.45`。
   - **沉浸交互 · 影片专属奥斯卡档案抽屉（参考 `refs/04-oscars-film-dossier-drawer.jpg`）**：点击任意影片不直接跳回普通 `/media/:id` 详情页，而是通过 **Portal** 从右侧滑出 `82vw`（最大 `1120px`）的暗夜玻璃档案抽屉（同步 URL `?film=<tmdbId>` 支持浏览器返回键关闭与直链分享），专注呈现该片的奥斯卡故事（战绩表盘、策展授奖词、学院派 vs 观众缘对焦标尺、本届获奖与提名惜败明细、影人 30 年冲奥轨迹弧线、高光剧照与预告），右上角保留 `进入片库完整详情 ↗` 出口（跳 `/media/:id`，**影片尚未入库 `media_items` 时隐藏/禁用该出口**）。
2. **按奖项纵览（平级视图 · 30 年编年史画廊，参考 `refs/05-oscars-chronicle-grid.jpg`）**：
   - 顶部横向筛选胶囊默认首位增加 **`全部汇总`**（按年份/获奖数纵览），其后依次为 `最佳影片`、`最佳导演`、`最佳男主角`、`最佳女主角`、`最佳动画长片`、`最佳国际影片`、`最佳摄影` 等核心奖项。
   - 右侧挂极简个人补片进度（联动 `user_states`：`已看 19 / 30`）与年代快跳锚点（`2020s / 2010s / 2000s / 1990s`）。
   - `2:3` 海报墙按时间倒序排布，点击海报打开专属奥斯卡档案抽屉，点击海报上方年份角标（如 `2024`）则直接跳入 2024 年的完整届次舞台。

---

## 2. 视觉系统与微组件设计规范

### 2.1 奥斯卡专属香槟金 Token 体系（已校准）
> **设计决策说明**：`refs/06` 与 `refs/07` 两张微组件参考板整体精密质感已定稿，但在落地到奥斯卡专题时，需将参考板中偏纯白/月光白的高光色统一向**低饱和建筑香槟金**校准，使页面与 Cinebox 暗夜基调融合的同时，拥有一眼可辨的奥斯卡专属金色呼吸感（**严禁使用高饱和明黄 `#FFD700` 或纯色粗进度条**）。

```css
:root {
  /* 基础暗夜画布（继承 Cinebox 现有红线） */
  --bg-canvas: #0B0C10;
  --bg-surface: #13151B;
  --bg-drawer: rgba(14, 16, 21, 0.94);
  --border-subtle: rgba(255, 255, 255, 0.08);

  /* 奥斯卡专属香槟金（克制、温润、高质感） */
  --oscar-gold-bright: #E8CF9C;           /* 核心高亮：表盘光弧顶端、激活刻度、重要数字 */
  --oscar-gold-primary: #D4B475;          /* 主装饰色：激活边框、月桂图标、光丝亮态 */
  --oscar-gold-muted: #8E774D;            /* 次级刻线：非激活金线、英文副标 */
  --oscar-gold-glow: rgba(212, 180, 117, 0.16);   /* 极柔氛围光晕 */
  --oscar-gold-border: rgba(212, 180, 117, 0.42); /* 悬停/选中发丝边框 */

  /* 对比维度冷银色（用于「观众缘」与「影评人」区分） */
  --cine-silver: #9BA7B8;

  /* 预留艾美奖色板（一期不启用） */
  --emmy-platinum-primary: #94B8D8;
}
```

### 2.2 核心微组件选型与使用场景（参考 `refs/06`、`refs/07`）
彻底废除 `refs/02` 与 `refs/04` 早期草图中的**圆点阵**和**粗进度条**，全部替换为以下高阶精密组件：

| 场景 | 选用组件 | 参考图编号 | 视觉与动效细节 |
| :--- | :--- | :--- | :--- |
| 档案抽屉头图 / 主展台核心战绩 | **莱卡极细环刻表盘（Aperture Dial）** | `refs/06` · **D** | 将 `assets/leica-aperture-dial-ticks.svg` 60 刻度底环内联为静态 `React.memo` SVG；外圈采用双层 `<circle>`（底层低透明宽晕环 + 顶层 `1.8px` `#E8CF9C` `motion.circle` 动画 `pathLength`，避免对动画帧实时计算重型 SVG `drop-shadow` 滤镜），切换影片时用 `CINEMA_EASE` 平滑扫出中奖比例，兼容 `0 / N` 与 `N / N` 边界，中心以 `tabular-nums` 显示大号 **`03`** `/ 10`。 |
| 右侧「本届获奖影片队列」每行 | **瑞士精密光丝刻度（1px Light Slits）** | `refs/06` · **B** | 视觉保持 `1px`（获奖项排在左侧且略高 `14px`、呈 `#E8CF9C` 微光；未中项 `8px`、`rgba(255,255,255,0.16)`），但每根光丝外包 `8–10px` 透明点击/悬停热区；悬停 Tooltip 通过 Portal 弹出（如 `最佳摄影 · WON`），防止被容器 `overflow-hidden` 裁切。 |
| 抽屉内「学院派 vs 观众缘」对比 | **单轴精密对焦标尺（Precision Focus Scale）** | `refs/07` · **1** | 复用 `assets/focus-scale-ruler-ticks.svg`（0–100 单轴刻度，零色块填充）；**数据诚实红线**：学院派取 `mc`（无则回退 `rt`），观众缘取 `imdb*10` / `douban*10` / `rtAudience` / `letterboxd*20` 均值，缺任一维度时仅渲染存在的一侧游标、绝不伪造分数。当 `\|Δ\| < 12` 时将温差标签移至轴外侧或标题右侧胶囊，并对游标文案做 `[8%, 92%]` 边界夹紧防止溢边。 |
| 主展台紧凑区评分概览 | **瑞士网格大数字矩阵（Typographic Matrix）** | `refs/07` · **2** | 空间紧凑时不画标尺，直接以超细大字 `90`（暖白/香槟金微调）与 `7.9`（冷银）分居极细竖线两侧，中央点缀极淡胶囊结论（如 `影评人偏爱` / `雅俗共赏`）。 |
| 可选增强：抽屉内奖项快速索引 | **微缩荣誉索引条（可选保留）** | `refs/06` · **C** | 作为抽屉内战绩明细的紧凑备选视图或筛选条，获奖项保留 `1px` 香槟金底线高亮，按实际联调效果决定是否默认展开。 |

### 2.3 关键动效与交互约束
- 严格复用 Cinebox 现有的 `motion/react` 曲线常量（`CINEMA_EASE`、`TAB_SPRING`、`DRAWER_SPRING`），避免过猛的弹跳感；卡片位移/缩放必须使用 `.cinema-card-motion` / `.cinema-img-motion`（Tailwind v4 安全过渡）。
- **动态影厅氛围光**：页面背景顶部径向光晕默认使用 `--oscar-gold-glow`；悬停/切换影片时，可平滑混合该影片 `media_items.dominant_color`（透明度严格压在 `10%–16%` 之间，保证暗夜纯净度）。
- **吸顶与毛玻璃边界**：将 `apps/web/src/index.css` 中 `html, body` 的 `overflow-x: hidden` 改为 `overflow-x: clip`，防止 `position: sticky`（`sticky top-16 z-40`）失效；`backdrop-filter` 仅保留给吸顶光轨、档案抽屉与 Radix Popover，严禁铺设在长列表卡片上。
- **时间轴交互**：30+ 年份轨道采用 `snap-x` 横向滚动磁吸容器，支持鼠标拖拽、滚轮横向滚动、左右方向键切换届次与选中项自动居中；悬停邻近届次时通过 TanStack Query 静默 `prefetchQuery` 实现零等待切年；所有数字均需启用 `font-variant-numeric: tabular-nums`。
- **Cinebox 红线核查**：严禁原生 `<select>`（年份速览用 Radix Popover 或移动端 `vaul` 面板）；严禁破坏 `16:9` / `2:3` / `3:4` 图幅比例；**严禁照抄 `refs/04` 里的虚假占位数据（如预告片时长 `02:48`、`70mm 胶片摄制`）**；`READ_ONLY_MODE=true` 下所有只读浏览、抽屉展开、时间轴切换完全可用，仅隐藏/禁用依赖写库的操作（如手动触发同步按钮、状态编辑）。

### 2.4 移动端（底部 4-Tab 栏）降级与手势规范
1. **吸顶光轨降级**：首屏内保留可横向滑动的精简磁吸年份轨（`touch-action: pan-x`）；滚出首屏后吸顶栏收口为单行 `44px` 暗玻璃条：左侧 `‹ 97th · 2025 ›`（箭头逐年切换，点击年份弹出 `vaul` 30 年快捷网格选择器），右侧 `舞台 / 纵览` 极简胶囊。
2. **非对称展台堆叠**：`< md` 断点下，65/35 左右分栏转为「上方横滑 `snap-x` 获奖影片队列（含小海报 + 片名 + 紧凑光丝与 `3/10` 数值）+ 下方当前选中影片主展台卡（评分采用**瑞士网格大数字矩阵**，完整对焦标尺留到抽屉展示）」。
3. **无 Hover 手势收口**：点击队列影片触发下方 5 肖像与工艺横卡高亮（替代 Hover 聚光灯）；禁用光丝单丝悬停浮层，改为并排显示 `3 冠 / 10 提`。
4. **档案抽屉降级**：`< md` 断点复用 `vaul` `Drawer.Root` 从底部拉起至 `92dvh`（`z-[60]` 覆盖底部 4-Tab 栏），支持顶部把手下拉关闭，单栏纵向排布。
5. **按奖项纵览海报墙**：移动端统一采用 **3 列 `2:3` 海报墙**（`grid-cols-3 gap-2.5`），左上极轻年份微标、右上克制已看对勾、下方 1 行片名；奖项与年代筛选分别置入可横滑单行 `no-scrollbar` 胶囊条；轻触打开 `vaul` 档案抽屉（抽屉内年份徽章可直达该届舞台）。

---

## 3. 后端数据模型与自动追新方案

### 3.1 SQLite Schema 设计（`apps/server/src/db/migrations.ts`）
近 30 年奥斯卡核心奖项与提名记录总量约 1,500–2,500 行，SQLite 毫秒级响应。表结构原生预留 `award_body` 字段以支持后续无缝接入艾美奖：

```sql
-- 1. 届次元数据与年度策展表
CREATE TABLE IF NOT EXISTS award_ceremonies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  award_body TEXT NOT NULL CHECK (award_body IN ('oscars', 'emmys')),
  ceremony_number INTEGER NOT NULL,          -- 如 97（第97届）
  ceremony_year INTEGER NOT NULL,            -- 颁奖年份，如 2025
  ceremony_date TEXT,                        -- 如 '2025-03-02'
  status TEXT NOT NULL DEFAULT 'finalized',  -- 'upcoming' | 'partial' | 'finalized'
  editorial_tagline TEXT,                    -- 年度一句策展定调（Phase 2 AI 生成落库）
  highlights_json TEXT,                      -- JSON: 最大赢家、最大陪跑、主要厂牌切片
  synced_at TEXT NOT NULL,
  UNIQUE(award_body, ceremony_year)
);

-- 2. 奖项获奖与提名明细表（纯范式，带非空确定性去重键）
CREATE TABLE IF NOT EXISTS media_awards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  award_body TEXT NOT NULL CHECK (award_body IN ('oscars', 'emmys')),
  ceremony_year INTEGER NOT NULL,
  ceremony_number INTEGER NOT NULL,
  category_key TEXT NOT NULL,                -- 标准化键，如 'best_picture', 'best_actor'
  category_name_zh TEXT NOT NULL,            -- 如 '最佳影片', '最佳男主角'
  category_group TEXT NOT NULL,              -- 'top' | 'acting_directing' | 'feature' | 'craft'
  is_winner INTEGER NOT NULL DEFAULT 0,      -- 1 = 获奖, 0 = 提名
  tmdb_id INTEGER,                           -- 与 media_type 联合关联 media_items(tmdb_id, media_type)
  media_type TEXT NOT NULL DEFAULT 'movie',  -- 'movie' | 'tv'
  imdb_id TEXT,                              -- 辅助对齐 media_items.imdb_id
  film_title_zh TEXT,                        -- 兜底展示名（尚未入库时使用）
  film_title_en TEXT,
  person_tmdb_id INTEGER,                    -- 关联 people.tmdb_person_id（导演/表演等）
  recipient_name TEXT,                       -- 获奖/提名人姓名（中文或英文）
  character_or_note TEXT,                    -- 角色名或备注
  dedupe_key TEXT NOT NULL,                  -- 非空确定性去重键（解决 SQLite NULL != NULL，支持同片多提名）
  source TEXT DEFAULT 'seed',                -- 'seed' | 'wikidata' | 'wikipedia'
  created_at TEXT NOT NULL,
  UNIQUE(award_body, ceremony_year, category_key, dedupe_key)
);

-- 3. 影片届次级策展授奖词表（与提名明细拆表，避免多提名重复存储）
CREATE TABLE IF NOT EXISTS award_film_notes (
  award_body TEXT NOT NULL CHECK (award_body IN ('oscars', 'emmys')),
  ceremony_year INTEGER NOT NULL,
  tmdb_id INTEGER NOT NULL,
  media_type TEXT NOT NULL DEFAULT 'movie',
  citation_zh TEXT,                          -- 影片专属奥斯卡策展授奖词（Phase 2 落库）
  llm_model TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (award_body, ceremony_year, tmdb_id, media_type)
);

CREATE INDEX IF NOT EXISTS idx_media_awards_body_year
  ON media_awards(award_body, ceremony_year DESC, is_winner DESC);
CREATE INDEX IF NOT EXISTS idx_media_awards_category
  ON media_awards(award_body, category_key, ceremony_year DESC);
CREATE INDEX IF NOT EXISTS idx_media_awards_tmdb_type
  ON media_awards(tmdb_id, media_type, award_body);
CREATE INDEX IF NOT EXISTS idx_media_awards_person
  ON media_awards(person_tmdb_id, award_body, ceremony_year ASC);
-- 稀疏索引加速 media_items.imdb_id 兜底对齐
CREATE INDEX IF NOT EXISTS idx_media_items_imdb_id
  ON media_items(imdb_id) WHERE imdb_id IS NOT NULL;
```

> **关联与 `READ_ONLY_MODE` 说明**：所有与 `media_items`、`user_states` 的联查必须使用 `(tmdb_id, media_type)` 复合条件，防止后续艾美奖（`tv`）与电影 ID 冲突；4 个只读查询接口挂 `/api/awards/*`，手动同步/种子导入/AI 批处理统一挂 `/api/admin/awards/*`（`POST`），天然受 `createReadOnlyMiddleware` 拦截保护。

### 3.2 每年 3 月自动追新定时任务（`node-cron` + 开机补偿）
为确保 2027、2028 年及以后每年颁奖后自动展示最新一届数据，新增 `apps/server/src/services/awards-sync.ts` 并注册到现有定时调度器与开机补偿钩子：

1. **历史基线与动态追新分治**：
   - **1996–2026（第 68–98 届）**：通过离线校验静态 JSON 种子 `apps/server/src/data/oscars-seed-1996-2026.json` 幂等导入（避免早期届次 Wikidata 本体不一致或 SPARQL 超时）。
   - **2027+ 年度追新**：走动态双轨链路（Wikidata SPARQL + Wikipedia/OpenAI 兜底），专注维护新届次与迟到元数据修正。
2. **冷热分层调度与错峰**：
   - **奥斯卡窗口期（每年 2 月 25 日 – 3 月 31 日）**：每天 **`03:20`**（早于 `04:00` 全库扩充，确保奥斯卡新片优先获得 TMDB 配额）触发一次嗅探；若当届 `status = 'finalized'` 则幂等跳过。
   - **常年低频兜底**：其余月份每月 1 日 `03:20` 跑一次轻量校验。
   - **开机补偿（Startup Catch-up）**：接入 `apps/server/src/index.ts` 现有的 `45s / 3m / 8m` 代理就绪重试机制（先查 `award_ceremonies.status` 与当日 `sync_logs`，已处理则零请求跳过），防止本地电脑凌晨关机漏跑。
   - （后续接入艾美奖时，仅需在同一调度器追加 9 月 10 日 – 9 月 30 日窗口即可。）
3. **双轨数据源与合规请求**：
   - **主链路（Wikidata SPARQL）**：提取 `P4947`（TMDB Movie ID）、`P345`（IMDb ID）与 **`P4985`**（TMDB Person ID），统一通过 `apps/server/src/services/http.ts` 的 `fetchExternal(..., { proxyUrl })` 发起并附带合规 Wikimedia `User-Agent`（避免 403）。
   - **兜底链路（Wikipedia + 现有 OpenAI 兼容客户端）**：若颁奖刚结束 24–48 小时内 Wikidata 尚未补全，拉取 Wikipedia 当届词条表格做结构化 JSON 提取，再通过 TMDB `/search/movie` + 上映年份校验反查 `tmdb_id`。
4. **独立 `JobType` 与自动联动**：
   - 在 `JobWorker` 新增独立 **`JobType: 'awards_media_sync'`**（优先级 `15`，高于 `ai_refine=20` 与 `ratings_fetch=30`），**不扣 `snowball_items` 每日 15 部上限**，改由 `tmdb` 配额保留线（剩余 `>= 80`）保护。入库后自动复用现有 `tmdb.setOnMediaSynced` 触发 `ratings_fetch` / 可选 `ai_refine`。
   - 同步完成且队列清空后，沿用 `AUTO_CLOUD_SYNC=true` 触发 `triggerCloudSync()` 自动推云上线。

### 3.3 REST API 规划（`apps/server/src/routes/awards.ts`）
- `GET /api/awards/ceremonies?body=oscars`：返回所有已入库届次摘要（年份、届次号、最佳影片缩略图、年度一句定调），供时间轴与「30年速览」使用。
- `GET /api/awards/ceremonies/:year?body=oscars`：返回单届完整全景数据——包含年度统计切片、按影片聚合的获奖队列（附各片 `won_count / nominated_count`、多源评分、`dominant_color`）、导演表演 5 项、视听工艺分组以及当前用户已看状态。
- `GET /api/awards/films/:tmdbId?body=oscars&year=2025`：返回「影片专属奥斯卡档案抽屉」所需完整数据——该片当届获奖与提名惜败明细、策展评语、学院派/观众缘评分拆解、高光剧照与预告，以及核心获奖影人在近 30 年内的冲奥轨迹数组。
- `GET /api/awards/chronicle?body=oscars&category=all|best_picture|...&decade=2020s`：返回「按奖项纵览」30 年海报编年史数据及当前用户补片进度（`watchedCount / totalCount`）。

---

## 4. 配套素材与参考图索引

| 文件路径 | 用途说明 |
| :--- | :--- |
| `refs/01-oscars-hero-stage.jpg` | 第一屏：全幅无边界大剧照 + `97th · 2025` + 磁吸光轨时间轴 |
| `refs/02-oscars-editorial-stage.jpg` | 第二屏：年度策展风向标 + 左 65% 主展台 / 右 35% 影片队列（*注意：圆点与黄条按第 2.2 节替换*） |
| `refs/03-oscars-lower-honors.jpg` | 第三屏：吸顶光轨 + 导演表演 `3:4` 肖像 + 视听工艺剧照横卡 + 双向聚光灯联动 |
| `refs/04-oscars-film-dossier-drawer.jpg` | 沉浸抽屉：影片专属奥斯卡档案（*注意：内部数据组件按第 2.2 节替换为莱卡表盘 + 单轴对焦标尺*） |
| `refs/05-oscars-chronicle-grid.jpg` | 平级视图：按奖项纵览 30 年画廊（需在筛选栏首位追加 `全部汇总`） |
| `refs/06-components-wins-ratio.jpg` | 微组件参考 1：采纳 **D（莱卡表盘）**、**B（光丝刻度）**、**A（大号分数）**；统一调整为香槟金色系 |
| `refs/07-components-critics-vs-audience.jpg` | 微组件参考 2：采纳 **1（单轴精密对焦标尺）**、**2（瑞士大数字矩阵）**；统一注入香槟金高光 |
| `assets/oscar-laurel-minimal.svg` | 定制极简建筑感月桂图标 SVG（`currentColor` 驱动） |
| `assets/leica-aperture-dial-ticks.svg` | 定制莱卡 60 刻度环 SVG 底环（配合动态弧线使用） |
| `assets/focus-scale-ruler-ticks.svg` | 定制 0–100 单轴精密对焦刻度尺 SVG 底轨 |

---

## 5. 确认的 5 步实施计划

- **Phase 1（核心架构 + 香槟金视觉质感 + 自动追新，Step 1 → Step 4）**：
  - **Step 1 · 数据底座与 30 年底库**：在 `packages/shared` 定义 DTO 与奖项字典；在 `migrations.ts` 新增 `award_ceremonies`、`media_awards`（含 `dedupe_key`）、`award_film_notes` 及复合索引；落地 1996–2026 静态种子 JSON + 幂等导入脚本与 4 个只读 `/api/awards/*` 接口 + `/api/admin/awards/*` 写接口。
  - **Step 2 · 每年 3 月自动追新**：新增 `services/awards-sync.ts`（Wikidata SPARQL 优先 + Wikipedia/OpenAI 兜底，经 `fetchExternal` + 合规 `User-Agent`）；扩展 `JobWorker` 支持 `awards_media_sync`；接入 `03:20` 错峰定时任务、`index.ts` 开机补偿与 `AUTO_CLOUD_SYNC`。
  - **Step 3 · 香槟金光学组件与届次舞台**：`index.css` 注入香槟金 Token 并切 `overflow-x: clip`；实现 `OscarLaurelIcon`、`ApertureDial`、`PrecisionLightSlits`、`PrecisionFocusScale` / `TypographicScoreMatrix`、`OpticalYearRail`（含 Radix `30年速览` Popover）；在 `DiscoverPage.tsx` 顶部加入口，新建 `/discover/awards` 默认「届次舞台」（三屏收口 + 双向聚光灯 + 艾美奖占位胶囊）。
  - **Step 4 · 档案抽屉 + 按奖项纵览 + 移动端收口 + E2E 验收**：实现 `OscarFilmDossierDrawer`（PC Portal 右抽屉 / 移动 `vaul` 底抽屉 + `?film=` 深链）与「按奖项纵览」（首位 `全部汇总` + 个人补片进度 + 年代快跳 + 移动 3 列海报墙）；完成单测、`typecheck`、`build` 及 PC（`1440×900`）/ 移动（`390×844`）与 `READ_ONLY_MODE` 实机浏览器 E2E 验证。
- **Phase 2（策展深度与影史连接，Step 5）**：
  - **Step 5 · AI 策展文案 + 影人 30 年冲奥轨迹 + 跨页荣誉联动**：扩展 `ai.ts` 与 `JobWorker`（`awards_ai_curate`）批量生成 `editorial_tagline` 与 `award_film_notes.citation_zh`；在档案抽屉内实现「影人 30 年冲奥轨迹弧线」；纵览页新增策展标签筛选（`横扫局 ≥5奖`、`最大陪跑`、`独立厂牌奇迹`、`非英语破局`）；在影片与影人详情页挂接克制的香槟金月桂微标反向跳转；完成 Phase 2 全量与实机 E2E 验收。
