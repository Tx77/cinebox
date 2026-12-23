# Cinebox — 本地多端私人影视聚合媒体库：架构与产品规格书（定稿版）

> 本文档为 **Cinebox** 项目的完整技术选型、产品功能与交互规范。
> 配套文档：`AGENTS.md`（开发入口）、`docs/DATABASE_AND_API.md`（数据库与接口契约）、`docs/DESIGN_PROMPTS.md`（未设计页面的 Gemini 生图提示词）、`docs/ROADMAP.md`（分阶段路线图）。
> 配套视觉参考：`cinebox-design-refs/`（已确认的 4 张设计图 `01~04.jpg` 与 `README.md`）。

---

## 1. 项目定位与核心目标

- **一句话定位**：运行在本地局域网（未来可无缝迁移至腾讯云 + 自定义域名）的「高质感、每天自动更新、兼顾追新与回顾」的私人电影/剧集聚合媒体库。
- **解决痛点**：现有平台信息割裂（TMDB 偏工具化且中文参差不齐、豆瓣拥挤且访问受限、Letterboxd 偏欧美电影且弱剧集），缺乏一个统一整合国内外流媒体、支持双语展示、审美克制且丝滑的个人浏览入口。
- **边界声明**：本平台**不提供**视频播放、磁力链接抓取或下载服务，仅作为汇总、策展、评分对比、预告观看与资料浏览的入口（支持「一键复制搜索词」及外部平台/自定义模板快捷跳转）。
- **多端与部署策略**：
  - **本地开发与局域网阶段**：单机 Node.js 24 常驻服务监听 `0.0.0.0:3456`，托管 API、本地缓存媒体与前端构建产物；PC 浏览器直接打开，iOS/iPadOS 通过 Safari 访问或添加到主屏幕（PWA），Android 后续用 Capacitor 打包轻量 APK（~8MB）并支持局域网扫码绑定地址。
  - **未来上云阶段**：所有持久化数据收敛在 `data/` 目录（`cinebox.db`、`config.json`、`media/`），支持单容器迁移至腾讯云并配置 HTTPS 域名与可选单用户访问密码。

---

## 2. 技术选型与整体架构

采用 **pnpm Monorepo + 全栈 TypeScript**，前后端共享类型、分类映射与年份刻度定义：

```text
cinebox/
├── AGENTS.md                        # 新 Agent 快速上手核心规则与架构地图
├── cinebox.md                       # 本规格书
├── cinebox-design-refs/             # 已确认设计图 (01~04.jpg) + README.md
├── .agents/skills/                  # 项目级 Skills（UI 红线 / 开发调试手册）
├── docs/                            # 数据库与 API 契约、路线图、Gemini 提示词
├── packages/
│   └── shared/                      # 共享 TypeScript 类型、统一 Genre 映射、年份刻度档位、工具函数
├── apps/
│   ├── server/                      # Node.js 24 + Hono + node:sqlite + sharp + node-cron
│   └── web/                         # React 19 + TypeScript + Vite 6 + Tailwind v4 + Motion + Vaul + Embla
└── data/                            # 唯一持久化数据目录（gitignored 除 .gitkeep）
    ├── cinebox.db                   # SQLite 单文件数据库（WAL + FTS5 trigram）
    ├── config.json                  # 可热更新运行配置（API Key / 代理 / AI / 鉴权 / 外链模板）
    └── media/                       # 本地转码缓存的 WebP 海报、剧照、头像与演示图
```

| 层级 | 定案选型 | 理由 |
| --- | --- | --- |
| **后端运行时** | **Node.js 24 + TypeScript (`Hono`)** | 前后端语言统一、共享类型；零原生编译负担；未来 Docker 化直上腾讯云 |
| **数据库** | **Node 内置 `node:sqlite` (`DatabaseSync`)** | 开启 WAL 与 FTS5 `trigram`，免 `better-sqlite3` C++ 编译坑，单文件易迁移 |
| **图像处理** | **`sharp` + `blurhash`** | Windows / Linux 预编译二进制开箱即用；转码有损 WebP、提取主色调与 BlurHash 占位 |
| **网络分流代理** | **`undici` (`ProxyAgent`) + `fetch-socks`** | 支持 HTTP/HTTPS/SOCKS5 代理；仅海外源（TMDB / 图片等）走代理，国内 AI 与本地服务直连 |
| **定时调度** | **`node-cron`** | 进程内常驻调度（追新雷达、在追剧集更新、每日片库考古） |
| **前端框架** | **React 19 + Vite 6 + Tailwind CSS v4** | 配合 **TanStack Query v5**（Hover 预加载 + 乐观更新）与 **React Router v7** |
| **交互与动效** | **`motion/react` + `vaul` + `embla-carousel-react`** | Embla 负责 16:9 横滑与 Top 10 惯性拖拽；Vaul 负责移动端阻尼筛选抽屉；卡片 Hover 用纯 CSS `transform` |
| **移动端打包** | **Phase 3：Capacitor Android 壳 + Web PWA** | 轻壳、微震反馈（Haptics）、返回手势与自定义后端地址扫码绑定 |

---

## 3. 核心产品设计（已确认定案）

### 3.1 四条自动扩充引擎
1. **全平台追新雷达**：每日拉取 TMDB 趋势榜与 Netflix / Apple TV+ / Max / Prime Video / Disney+ / Hulu 热播，自动更新剧集连载进度（如 `更新至 S02E06`）。
2. **“以片推片”兴趣雪球**：标记 `想看` / `在追` / `已看` 后，后台异步抓取关联 `recommendations` 与 `similar` 入库。
3. **影人作品全集深挖**：影人页支持一键同步其代表作进本地库，过滤脱口秀/客串/短片脏数据，并高亮标出个人 `已看 / 想看 / 在追` 进度。
4. **每日“片库考古”盲盒**：每日从 1980–2023 高分经典中随机筛选入库，供首页回顾行展示。

### 3.2 个人状态机、片单与观影记录
- **4 种个人状态**：
  - `watching`（**在追**，剧集专属，支持记录当前看到 `SxxEyy`）
  - `watchlist`（**想看**）
  - `watched`（**已看**）
  - `skipped`（**跳过**）
- **轻量个人评价**：支持 `1–10` 个人评分与短评 `note`。
- **自定义合集**：支持创建主题片单（如「雨夜科幻」「周末连刷」）并加入/移除作品。
- **「今晚帮我挑一部」盲盒**：在片单（默认 `想看`）中支持按类型/时长等条件随机抽取一部。
- **找片去噪**：首页与片库默认隐藏 `已跳过`（可在「片单 → 已跳过」找回）；片库提供一键 **`隐藏已看`** 开关。

### 3.3 本地秒搜 + 一键联网搜 TMDB 入库
- `Cmd/Ctrl + K` 搜索弹窗上半区毫秒级展示**本地片库 + 影人**结果（FTS5 trigram + 短词 `LIKE` 兜底）。
- 底部固定提供 **「在 TMDB 联网搜索 “xxx”」** 入口，同时支持直接粘贴 TMDB 链接或 `tt1234567` IMDb ID，搜到后一键入库并可选同步标记状态。

### 3.4 可插拔 AI 文案精修（OpenAI 兼容层）
- 后端提供统一的 OpenAI 兼容配置（`启用开关` / `预设` / `Base URL` / `API Key` / `Model`），支持一键切换 **DeepSeek API**（国内直连、低成本、无 GPU 可上云）、**本地 Ollama**（如 Qwen 轻量版）或任意兼容服务。
- 产出三层结构：`tagline_zh`（一句话钩子）、`overview_zh_refined`（不剧透梗概）、`vibe_tags`（可点击跳转片库筛选的 3–4 个氛围标签）。
- 渐进降级：未启用 AI 时完全正常使用 TMDB 中/英文简介。

### 3.5 首页结构（让四条引擎看得见）
1. **Hero 全幅宽屏轮播**（3–5 部，新片 + 高分经典混排；无字 `16:9` 剧照、双语标题、多源评分、不伪造 `4K HDR`）
2. **正在追更**（条件显示：仅存在 `watching` 剧集时出现，带更新状态角标）
3. **本周上新 · 追新雷达**（Embla `16:9` 横滑行，PC 悬停微放大展开钩子与快捷按钮）
4. **口碑 Top 10**（巨型描边数字 `1–10` + `2:3` 竖版电影海报，带最低评分人数门槛防刷榜）
5. **为你延展**（条件显示：`2:3` 竖版行，标注推荐来源）
6. **今日考古 · 经典回顾**（`16:9` 横滑行，1980–2023 经典佳作）

### 3.6 分类片库、年份时间轴与详情页闭环
- **PC 片库**：顶栏 `全部 / 电影 / 剧集` + 平台筛选 + 排序 + `隐藏已看`；带暗色剧照底图的类型胶囊（统一电影/剧集 Genre 映射）；横向磁吸年份刻度尺；6 列 `2:3` 竖版海报墙（默认干净无叠字，Hover 浮现遮罩/双评分/快捷操作）。
- **年份刻度尺（统一磁吸档位）**：`全部` | `80s及更早` | `90s` | `2000s` | `2010–16` | `2017`–`2026` 逐年（共 15 档，再次点击当前档位回到 `全部`）。
- **移动端片库**：**3 列 `2:3` 竖版海报墙**（右上角克制评分小胶囊 + 下方 1 行片名/年份；轻触进详情、长按弹快捷菜单）；右上角筛选按钮拉起 `vaul` 毛玻璃底部抽屉（媒体类型 + 磁吸年份尺 + 类型胶囊 + 最低评分细线滑块 + 实时 `查看 N 部`）。
- **详情页**：上半屏无字 `16:9` 剧照 + `dominant_color` 微弱环境光 + 双语标题 + 多源评分（无分自动隐藏）+ 可点击 `vibe_tags` + 预告/状态/复制/外链按钮（含自定义外链模板）+ 下划线 Tab（概览 / 预告与花絮 / 演职员 / 相似推荐，剧集追加「分季选集」）。
- **预告片策略**：默认展示本地 `16:9` 剧照 + 视频类型徽章（不伪造时长角标）；点击后暗场淡入 `youtube-nocookie.com` iframe，并提供「在 YouTube 打开」与「复制片名搜预告」兜底。

---

## 4. 数据源、代理与安全策略

- **TMDB v3 API**：支持 API Key 或 Bearer Token 自动识别；`append_to_response` 合并请求减少额度消耗；`language=null` 无字宽幅剧照优先；图片通过后端代理下载并转为本地 WebP（支持首次请求 Pull-through 按需缓存）。
- **分流代理**：`config.proxyUrl` 支持 `http://`、`https://`、`socks5://`、`socks5h://`，仅对海外源（TMDB / 图片 / 未来的 OMDb/MDBList）生效。
- **可选单用户鉴权**：当 `config.authPassword`（或 `AUTH_PASSWORD` 环境变量）非空时自动启用 HttpOnly Cookie 登录保护；本地留空即免登，上云挂域名时填入即安全。
- **非 HTTPS 剪贴板兼容**：局域网 HTTP 访问时，`copyTextSafe` 自动降级 `textarea + execCommand('copy')`。
- **冷启动演示模式**：无 TMDB Key 时支持一键加载 **18 部本地生成电影感 SVG→WebP 演示片库**，无网零破图体验全部交互，且支持一键清除演示数据。

---

## 5. 阶段路线图

详见 [docs/ROADMAP.md](docs/ROADMAP.md)：
- **Phase 1（当前）**：文档与协作规范底座 + 全栈骨架 + SQLite/代理/TMDB 抓取/图片缓存 + 18 部演示片库 + 核心页面（首页、分类与年份尺、详情页与预告、片单与盲盒、影人页、`Cmd+K` 搜索、控制台抽屉）+ 单元/API/E2E 自测。
- **Phase 2**：OpenAI 兼容 AI 异步精修队列（持久化 `jobs` 优先级队列 + 结构化输出）、自动雪球扩充与影人同步调度打磨。
- **Phase 3**：Web PWA 完善 + Capacitor Android APK（Haptics、返回手势、扫码绑定地址）+ 按需 PC 轻壳。
- **Phase 4**：多源评分增强（MDBList / OMDb + 可选低频豆瓣缓存层）。
