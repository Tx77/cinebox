# Cinebox 路线图与阶段验收

## Phase 1：骨架与核心全栈闭环（已完成，待验收）
- [x] 确立技术栈（Node 24 + Hono + `node:sqlite` + sharp + React 19 + Tailwind v4 + Motion + Vaul + Embla）
- [x] 更新 `cinebox.md`、`AGENTS.md`、`docs/` 与 `.agents/skills/`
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
- [ ] 完善 Web PWA（Manifest + iOS 图标 + 局域网 HTTPS 指引）
- [ ] Capacitor Android APK（Haptics 微震反馈对接年份尺与长按菜单、系统返回键、扫码绑定后端地址、明文 HTTP 安全配置）
- [ ] 按需补 PC 轻量托盘壳或 Docker Compose 一键部署腾讯云

## Phase 4：多源评分增强
- [ ] 按需接入 MDBList / OMDb API（IMDb / RT / Metacritic / Letterboxd 评分）
- [ ] 可选低频豆瓣 ID / 评分缓存层（严禁放入主同步链路）
