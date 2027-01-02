# Cinebox 本地 PC 桌面与 PWA 使用指南

本文说明如何在本地 Windows 电脑、iOS / Android 手机上获得接近原生 App 的 Cinebox 使用体验，并保持所有外部 API 合规防封。

---

## 1. PC 本地一键启动（无命令行摩擦）

仓库根目录提供了两个双击脚本：
- **`Start-Cinebox.bat`**：后台静默启动本地服务（监听 `0.0.0.0:3456`），若尚未构建会自动执行 `pnpm build`，就绪后自动用 Edge 或 Chrome 的 `--app` 模式打开无边框独立桌面窗口。
- **`Stop-Cinebox.bat`**：安全停止后台 Cinebox Node 服务并清理 PID 文件。

运行时日志与 PID 保存在 `data/`（`data/.cinebox.pid`、`data/server.log`、`data/server.err.log`），已被 `.gitignore` 忽略。

> **自动云同步**：`scripts/cinebox-desktop.ps1`（由 `Start-Cinebox.bat` 与 `scripts/cinebox-autostart.vbs` 调用）默认设置 `AUTO_CLOUD_SYNC=true`，本地扩库完成后会自动触发 `scripts/sync-to-server.mjs --warm` 同步数据库、脱敏配置与增量图片到云端（日志见 `data/cloud-sync.log`）。如需临时关闭可手动设置 `AUTO_CLOUD_SYNC=false`；双端代码更新可使用 `pnpm deploy:app`（`--app-only`，仅更新构建产物不碰线上 `data/`，兼容 macOS 原生 SSH 与 Windows），PC 全量带库更新仍使用 `node scripts/sync-to-server.mjs --with-app`。

---

## 2. 安装为桌面 PWA（推荐）

当服务运行并从 `http://localhost:3456` 访问时：
1. 在 **Chrome / Edge** 地址栏右侧点击「安装 Cinebox」图标，或在 Cinebox 右上角 **控制台 → 桌面应用与局域网连接** 中点击 **「安装为桌面应用（独立窗口）」**。
2. 安装后可固定到 Windows 任务栏或开始菜单，具备独立窗口标题栏与暗黑影院图标。

> **关于 Service Worker 策略**：仅在生产构建且为 `localhost` / `127.0.0.1` 或 HTTPS 源下启用。Service Worker 仅缓存应用外壳静态资源，**永不拦截 `/api/*` 与 `/media/*`**，避免旧数据缓存或双份图片存储。

---

## 3. 桌面方案对比：PWA / `--app` 窗口 vs 独立 `.exe` 安装包

| 维度 | 桌面 PWA / `Start-Cinebox.bat` | Electron / Tauri `.exe` 安装包 |
| --- | --- | --- |
| 体积与启动速度 | **极轻量（0 额外运行时）**，秒开 | Electron ~150MB+；Tauri 仍需打包或外挂 Node 24 后端 |
| 视觉与窗口体验 | 独立无边框窗口、任务栏图标、快捷键 | 同左，额外多系统托盘/开机自启 |
| 局域网多端共用 | 天然由同一个本地服务同时托管 PC 与手机 | 同样需要后台服务常驻 |
| 维护成本 | **低**，`pnpm build` 即同步更新 | 高，每次迭代需重新签名与分发安装包 |

**建议**：本地阶段优先使用「`Start-Cinebox.bat` + 桌面 PWA」；等所有个人功能稳定后，若确实需要系统托盘或开机自启，再评估补一层轻量 Tauri / 托盘壳。

---

## 4. 手机局域网访问与添加到主屏幕

1. 确保手机与电脑处于同一 Wi-Fi。
2. 在 PC 端打开 Cinebox **控制台 → 桌面应用与局域网连接**，用手机扫描二维码（或输入 `http://<局域网IP>:3456`）。
3. **iOS / iPadOS Safari**：点击底栏「分享 → 添加到主屏幕」，将以全屏暗色状态栏运行。
4. **Android Chrome**：点击右上角菜单「添加到主屏幕 / 安装应用」。

> **可选局域网 HTTPS**：在非 HTTPS 的局域网 HTTP 环境下，部分浏览器不会自动启用 PWA Service Worker；剪贴板复制已内置降级兼容。若希望手机局域网也启用完整 HTTPS PWA，可在本地用 `mkcert` 签发证书并通过 Caddy 反向代理至 `127.0.0.1:3456`。

---

## 5. TMDB / OMDb / MDBList 合规与安全配额默认值

Cinebox 仅用于个人片单与资料聚合，不提供视频播放、磁力或下载，界面已包含 TMDB 要求的归属声明（*This product uses the TMDB API but is not endorsed or certified by TMDB*）。

系统默认启用以下防封保护（均可在控制台调整，并在服务端钳制安全上限）：

| 项目 | 默认安全值 | 保护机制 |
| --- | --- | --- |
| TMDB 每日配额 | `500 次/天`（交互搜索额外预留 30 次） | 串行最小间隔 `260ms`；`429` 按 `Retry-After` 退避重试，仍限流则熔断 15 分钟 |
| 雪球扩充上限 | `15 部/天`（单次触发最多 3 部） | 仅 depth=1，达上限自动跳过 |
| 增量同步最小间隔 | `30 分钟` | 近期已同步自动跳过（追更 12h / 其余 24h / 初始化与影人 7 天） |
| OMDb / MDBList | `800 次/天` | 串行最小间隔 `550ms`；遇 `429` 或日限额提示熔断至次日 UTC 0 点 |
| 冗余请求削减 | 自动 | 中文原声条目跳过 `en-US` 请求；演示条目永不请求外部评分 |
