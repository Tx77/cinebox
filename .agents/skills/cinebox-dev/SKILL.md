---
name: cinebox-dev
description: Cinebox 本地开发、数据库迁移、代理调试、测试与验证手册。执行构建、启动、数据库改动或排查运行问题时启用。
---

# Cinebox 开发与调试手册

## 环境前提
- Node.js `v24.21.0`（使用内置 `node:sqlite` 的 `DatabaseSync`）
- `pnpm` `8.13.1`
- Shell：Windows PowerShell 5.1（用 `;` 串联命令并检查 `$LASTEXITCODE`，禁止 `&&`）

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
5. **验收流程**：
   - 先 `pnpm typecheck; pnpm build; pnpm test`；
   - 再以生产单端口模式启动服务，校验 `/api/health`、首页/分类/详情/专题（含 `/discover/awards` 届次舞台、档案抽屉、按奖项纵览）/片单/影人/搜索/控制台抽屉在 PC（`1440×900`）与移动（`390×844`）无报错无破图；涉及写保护的新路由须额外验证 `READ_ONLY_MODE=true`；
   - 验证完务必关闭后台测试进程。
