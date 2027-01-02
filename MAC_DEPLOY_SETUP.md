# Mac 端一次性部署配置指南（阅后即焚）

> 本文件**不包含任何密码、密钥或公网服务器地址**，仅用于指引 Mac 端一次性拉取局域网部署配置、完成验证后立即删除并提交。

## 1. 确认已拉取最新代码

```bash
git pull origin main
git log -n 2 --oneline
```

确认已包含提交 `6fb32ea`（修复了 `scripts/sync-to-server.mjs` 远端 DB 计数校验的引号问题）及本文件。

---

## 2. 一次性拉取 `data/deploy.json`（仅限局域网，1 次下载 / 15 分钟有效）

PC 端已启动阅后即焚局域网临时服务，下载成功 1 次后会自动销毁关闭：

```bash
mkdir -p data
curl -fsS --noproxy '*' "http://192.168.50.208:3459/ea3b9d160a2287bc3b520c16a43501929a2023474388dc2c5243723d65615a07" -o data/deploy.json
chmod 600 data/deploy.json
```

拉取后**仅做结构校验（严禁打印 `password` 或文件内容）**：

```bash
node -e '
const fs = require("fs");
const cfg = JSON.parse(fs.readFileSync("data/deploy.json", "utf8"));
const ok = Boolean(cfg.host && cfg.user && cfg.remoteDir && (cfg.password || cfg.identityFile));
console.log({ ok, hasHost: Boolean(cfg.host), hasUser: Boolean(cfg.user), remoteDir: cfg.remoteDir, authMode: cfg.identityFile ? "identityFile" : cfg.password ? "password" : "none" });
if (!ok) process.exit(1);
'
git status --short
```

- 确认 `ok: true`，且 `git status --short` 中**不会出现** `data/deploy.json`（已被 `.gitignore` 忽略）。
- 若 `curl` 报 `EHOSTUNREACH` / `Operation not permitted`，请在 Mac「系统设置 → 隐私与安全性 → 本地网络」中打开终端 / IDE 的权限后重试。
- 若返回 `410` 或连接被拒绝（链接已消费或 15 分钟超时），请让用户在 PC 端重新开一个一次性链接。

---

## 3. 预检（不上传、不修改线上）

```bash
node scripts/sync-to-server.mjs --app-only --dry-run
```

确认输出包含：
- `"mode": "app-only"`
- `"transport": "openssh"`
- `"touchesRemoteDb": false`
- `"touchesRemoteConfig": false`
- `[sync] DRY RUN OK.`

---

## 4. 正式验证 Mac 端仅代码发布

```bash
pnpm deploy:app
```

确认输出包含：
- `REMOTE HEALTH`（`"readOnly":true`）
- `REMOTE DB COUNTS`
- `PM2 LIST`（`cinebox` 状态为 `online`）
- `[sync] DONE.`

> **分工红线**：Mac 端以后**只使用 `pnpm deploy:app`（`--app-only`）发布代码和前端构建产物**。**严禁**在 Mac 上执行 `--with-app` 或 `pnpm deploy:sync`（数据库与媒体缓存同步统一保留在 PC 端执行）。

---

## 5. 验证完成后立即删除本文件并提交

```bash
git rm MAC_DEPLOY_SETUP.md
git commit -m "chore: remove temporary Mac deploy setup guide"
git push origin main
```

---

## 可选：后续长期安全加固（推荐）

验证通过后，可在 Mac 上生成 SSH 密钥并加入服务器 `~/.ssh/authorized_keys`，然后把 Mac 本机 `data/deploy.json` 中的 `"password"` 字段替换为 `"identityFile": "~/.ssh/id_ed25519"`，不再在 Mac 本地保留明文密码。
