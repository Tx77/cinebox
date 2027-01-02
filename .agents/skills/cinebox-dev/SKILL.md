---
name: cinebox-dev
description: Cinebox 本地开发、数据库迁移、代理调试、测试与验证手册。执行构建、启动、数据库改动或排查运行问题时启用。
---

# Cinebox 开发与调试手册

## 环境前提
- Node.js `v24.21.0`（使用内置 `node:sqlite` 的 `DatabaseSync`）
- `pnpm` `8.13.1`
- Shell：Windows 外层为 PowerShell 5.1 时一律经 `pwsh -NoProfile` 调用 PowerShell 7（可在 `pwsh` 内直接使用 `&&`）。

## 常用指令
```powershell
pnpm install
pnpm dev         # 开发：后端 3456 + Vite 5173
pnpm typecheck   # 全量 TS 检查
pnpm build       # 构建 shared -> server -> web
pnpm test        # 后端集成测试（临时 SQLite 库）
pnpm start       # 生产单端口启动（0.0.0.0:3456 托管 apps/web/dist）
```

## 关键实现要点
1. **`node:sqlite` 事务**：`DatabaseSync` 没有 `.transaction()`，一律复用 `apps/server/src/db/index.ts` 的 `withTransaction(db, fn)`。
2. **FTS5 trigram 搜索**：搜索词去空格 `< 3` 字符时必须回退 `LIKE`，否则 trigram `MATCH` 返回空集。
3. **数据重置与演示模式**：
   - 持久化数据全在 `data/`；
   - 无 TMDB Key 时可通过 `POST /api/admin/seed-demo` 或首页引导按钮载入 18 部本地生成 WebP 演示片库。
4. **网络分流代理**：
   - 在控制台抽屉设置 `proxyUrl`（支持 `http://`、`https://`、`socks5://`、`socks5h://`）；
   - 仅海外源（TMDB / 图片 / Wikidata SPARQL / Wikipedia）走 `fetchExternal()` 代理（访问 Wikimedia 必须附带合规 `User-Agent`），本地服务与国内 AI API 不走代理。
5. **每日自动扩库优先级**：
   - `TmdbService` 采用两阶段每日扩库：Phase 1 先跑 12 个常规精选维度（受 `expandBatchSize` 与 `maxLibraryItems` 约束），Phase 2 自动用当日剩余 TMDB 额度（保底预留 `AWARDS_EXPAND_QUOTA_RESERVE = 60` 次交互额度）持续补齐 `media_awards` 中缺失的三大奖作品，顺序固定为 **获奖优先 → 奥斯卡 → 金球奖 → 艾美奖 → 新届优先 → 提名多优先**（不受 `expandBatchSize` / `maxLibraryItems` 阻断；`tmdb_id` 已有的先同步，剩余再尝试对有 `imdb_id` / 片名的历史条目进行年代防错配回填绑定）。
   - `awards-sync.ts` 的艾美奖 Wikipedia 兜底搜索统一通过 `pickBestEmmyTvCandidate()` 过滤首播晚于当届年份的未来重拍剧，并保留可选 `seasonNumber`；`/api/awards/*` 按 `tv_seasons` 与官方资格窗口（`(Y-1)-06-01 ~ Y-05-31`）计算艾美奖 `seasonNumber` / `seasonAirYear`；`awards-seed.ts` 的 `ON CONFLICT DO UPDATE` 会同步更新 `category_name_zh`（修正历史译名时可直接幂等重导）。
6. **验收与云端部署流程**：
   - 先 `pnpm typecheck && pnpm build && pnpm test`（Windows 外层 PS 5.1 请经 `pwsh -NoProfile` 调用）；
   - 再以生产单端口模式启动服务，校验 `/api/health`、首页/分类/详情/专题（含 `/discover/awards?body=oscars|emmys|golden_globes`、档案抽屉、6 列无边框历届目录、按奖项浏览）/片单/影人/搜索/控制台抽屉在 PC（`1440×900`）与移动（`390×844`）无报错无破图；涉及弹层/抽屉改动时必测移动端 `vaul` 档案抽屉内打开 `TrailerModal` 后点击 `X` 与背景遮罩均可正常关闭且 0 console error；涉及写保护的新路由须额外验证 `READ_ONLY_MODE=true`；
   - 云端只读展示部署统一使用 `node scripts/sync-to-server.mjs --with-app`（PC 带库全量：打包 `dist`、一致性快照 `VACUUM INTO`、脱敏 `config.json`、原子切换并以 `READ_ONLY_MODE=true` 重启 PM2 `cinebox`）；仅更新前后端代码（如 macOS 无本地 `data/cinebox.db` 时）使用 `pnpm deploy:app`（`node scripts/sync-to-server.mjs --app-only`，仅替换 `dist` 并重启 PM2，不碰线上 `data/`；支持 `data/deploy.json` 或 `CINEBOX_DEPLOY_*` 环境变量及 `identityFile`，macOS/Linux 走原生 OpenSSH，Windows 密码登录兼容 `paramiko`）。
   - 验证完务必关闭临时后台测试进程。
