import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const DB_PATH = path.join(DATA_DIR, 'cinebox.db');
const CFG_PATH = path.join(DATA_DIR, 'config.json');
const DEPLOY_CFG_PATH = path.join(DATA_DIR, 'deploy.json');

function loadDeployConfig() {
  let fileCfg = {};
  if (fs.existsSync(DEPLOY_CFG_PATH)) {
    fileCfg = JSON.parse(fs.readFileSync(DEPLOY_CFG_PATH, 'utf-8'));
  }
  const host = (process.env.CINEBOX_DEPLOY_HOST || fileCfg.host || '').trim();
  const port = Number(process.env.CINEBOX_DEPLOY_PORT || fileCfg.port || 22) || 22;
  const user = (process.env.CINEBOX_DEPLOY_USER || fileCfg.user || '').trim();
  const password = process.env.CINEBOX_DEPLOY_PASS || fileCfg.password || '';
  const remoteDir = (process.env.CINEBOX_DEPLOY_DIR || fileCfg.remoteDir || '/opt/cinebox').trim();
  const readOnlyEnv = process.env.CINEBOX_DEPLOY_READ_ONLY;
  const readOnly =
    readOnlyEnv !== undefined
      ? ['1', 'true', 'yes'].includes(readOnlyEnv.trim().toLowerCase())
      : fileCfg.readOnly !== false;

  if (!host || !user || !password) {
    throw new Error(
      `Missing deploy credentials. Create gitignored ${DEPLOY_CFG_PATH} with { "host", "port", "user", "password", "remoteDir", "readOnly": true } or set CINEBOX_DEPLOY_* env vars.`
    );
  }
  return { host, port, user, password, remoteDir, readOnly };
}

function walkFiles(dir, baseDir = dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name === '_opt') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, baseDir, out);
    } else if (entry.isFile()) {
      out.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return out;
}

function runCmd(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: opts.capture ? ['pipe', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf-8',
    ...opts,
  });
  if (res.status !== 0) {
    const detail = opts.capture ? `\n${res.stderr || res.stdout || ''}` : '';
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}${detail}`);
  }
  return res;
}

function runPython(script, envExtras) {
  const res = spawnSync('python', ['-'], {
    cwd: ROOT,
    input: script,
    encoding: 'utf-8',
    env: { ...process.env, ...envExtras },
    maxBuffer: 20 * 1024 * 1024,
  });
  if (res.status !== 0) {
    throw new Error(`Python SSH step failed (${res.status}):\n${res.stderr || ''}\n${res.stdout || ''}`);
  }
  return res.stdout;
}

function main() {
  const argv = new Set(process.argv.slice(2));
  const shouldWarm = argv.has('--warm');
  const withMedia = argv.has('--with-media') || shouldWarm;
  const withApp = argv.has('--with-app');
  const deploy = loadDeployConfig();

  if (withApp) {
    console.log('[sync] Building project before packaging app bundle...');
    if (process.platform === 'win32') {
      runCmd(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'pnpm.cmd build'], { shell: false });
    } else {
      runCmd('pnpm', ['build']);
    }
  }

  if (shouldWarm) {
    console.log('[sync] Running local media cache warm-up...');
    runCmd(process.execPath, [path.join(__dirname, 'warm-media-cache.mjs')]);
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-sync-'));
  const stageDir = path.join(tmpRoot, 'stage');
  fs.mkdirSync(stageDir, { recursive: true });

  try {
    // 1. Consistent SQLite snapshot via VACUUM INTO
    console.log('[sync] Creating SQLite snapshot via VACUUM INTO...');
    const snapDbPath = path.join(stageDir, 'cinebox.db');
    const srcDb = new DatabaseSync(DB_PATH);
    srcDb.exec('PRAGMA busy_timeout = 5000;');
    const escapedSnap = snapDbPath.replace(/\\/g, '/').replace(/'/g, "''");
    srcDb.exec(`VACUUM INTO '${escapedSnap}'`);
    srcDb.close();

    const checkDb = new DatabaseSync(snapDbPath, { readOnly: true });
    const integrity = checkDb.prepare('PRAGMA integrity_check').get();
    const localCounts = {
      media_items: checkDb.prepare('SELECT COUNT(*) AS c FROM media_items').get().c,
      people: checkDb.prepare('SELECT COUNT(*) AS c FROM people').get().c,
      media_videos: checkDb.prepare('SELECT COUNT(*) AS c FROM media_videos').get().c,
    };
    checkDb.close();
    if (integrity?.integrity_check !== 'ok') {
      throw new Error(`SQLite snapshot integrity check failed: ${JSON.stringify(integrity)}`);
    }
    console.log('[sync] Snapshot OK:', JSON.stringify(localCounts));

    // 2. Sanitize config.json (clear loopback proxyUrl; never log secrets)
    const cfg = fs.existsSync(CFG_PATH) ? JSON.parse(fs.readFileSync(CFG_PATH, 'utf-8')) : {};
    const oldProxy = typeof cfg.proxyUrl === 'string' ? cfg.proxyUrl : '';
    let proxyCleared = false;
    if (/127\.0\.0\.1|localhost|\[::1\]/i.test(oldProxy)) {
      cfg.proxyUrl = '';
      proxyCleared = true;
    }
    cfg.port = Number(cfg.port) || 3456;
    fs.writeFileSync(path.join(stageDir, 'config.json'), JSON.stringify(cfg, null, 2), 'utf-8');
    console.log('[sync] Config sanitized:', JSON.stringify({ port: cfg.port, proxyCleared }));

    // 3. Optional delta media sync (DB-only by default; cloud pulls TMDB images on demand)
    if (withMedia) {
      console.log('[sync] Listing existing media files on remote server...');
      const remoteListOut = runPython(
        `
import os, paramiko
client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(os.environ['SSH_HOST'], port=int(os.environ['SSH_PORT']), username=os.environ['SSH_USER'], password=os.environ['SSH_PASS'], timeout=15)
rd = os.environ['REMOTE_DIR']
cmd = f"mkdir -p '{rd}/data/media' && cd '{rd}/data/media' && find . -type f | sed 's|^\\\\./||'"
stdin, stdout, stderr = client.exec_command(cmd, timeout=30)
print(stdout.read().decode('utf-8', errors='replace'))
code = stdout.channel.recv_exit_status()
client.close()
if code != 0:
    raise SystemExit(code)
`,
        {
          SSH_HOST: deploy.host,
          SSH_PORT: String(deploy.port),
          SSH_USER: deploy.user,
          SSH_PASS: deploy.password,
          REMOTE_DIR: deploy.remoteDir,
        }
      );

      const remoteFiles = new Set(
        remoteListOut
          .split(/\r?\n/)
          .map((s) => s.trim().replace(/\\/g, '/'))
          .filter(Boolean)
      );
      const localFiles = walkFiles(MEDIA_DIR);
      const deltaFiles = localFiles.filter((rel) => !remoteFiles.has(rel));
      console.log(
        `[sync] Media files: local=${localFiles.length}, remote=${remoteFiles.size}, delta=${deltaFiles.length}`
      );

      let deltaBytes = 0;
      for (const rel of deltaFiles) {
        const src = path.join(MEDIA_DIR, rel);
        const dst = path.join(stageDir, 'media', rel);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
        deltaBytes += fs.statSync(src).size;
      }
      if (deltaFiles.length > 0) {
        console.log(`[sync] Staged ${deltaFiles.length} delta files (${(deltaBytes / 1024 / 1024).toFixed(2)} MB)`);
      }
    } else {
      console.log('[sync] DB + config only mode (pass --with-media to also upload local media files)');
    }

    // 5. Pack data archive (and optional app archive)
    const tarCmd = process.platform === 'win32' ? 'tar.exe' : 'tar';
    const dataTar = path.join(tmpRoot, 'cinebox-sync-data.tar.gz');
    runCmd(tarCmd, ['-czf', dataTar, '-C', stageDir, '.']);
    console.log(
      `[sync] Packed data archive: ${(fs.statSync(dataTar).size / 1024 / 1024).toFixed(2)} MB`
    );

    let appTar = '';
    if (withApp) {
      appTar = path.join(tmpRoot, 'cinebox-app.tar.gz');
      runCmd(tarCmd, [
        '-czf',
        appTar,
        '-C',
        ROOT,
        'package.json',
        'pnpm-workspace.yaml',
        'pnpm-lock.yaml',
        'packages/shared/package.json',
        'packages/shared/dist',
        'apps/server/package.json',
        'apps/server/dist',
        'apps/web/package.json',
        'apps/web/dist',
      ]);
      console.log(
        `[sync] Packed app archive: ${(fs.statSync(appTar).size / 1024 / 1024).toFixed(2)} MB`
      );
    }

    // 6. Upload & apply atomically on remote server
    console.log('[sync] Uploading archive(s) and applying on server...');
    const applyOut = runPython(
      `
import os, sys, time, paramiko

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(os.environ['SSH_HOST'], port=int(os.environ['SSH_PORT']), username=os.environ['SSH_USER'], password=os.environ['SSH_PASS'], timeout=15)

def run(cmd, timeout=120):
    stdin, stdout, stderr = client.exec_command(cmd, timeout=timeout)
    out = stdout.read().decode('utf-8', errors='replace')
    err = stderr.read().decode('utf-8', errors='replace')
    code = stdout.channel.recv_exit_status()
    if out.strip():
        print(out.strip())
    if err.strip():
        print(err.strip(), file=sys.stderr)
    if code != 0:
        raise RuntimeError(f"Remote cmd failed ({code}): {cmd}")

rd = os.environ['REMOTE_DIR']
data_tar = os.environ['DATA_TAR']
app_tar = os.environ.get('APP_TAR', '')
read_only = os.environ.get('READ_ONLY', 'true') == 'true'

run("rm -rf /tmp/cinebox-sync && mkdir -p /tmp/cinebox-sync /tmp/cinebox-sync/data")

sftp = client.open_sftp()
t0 = time.time()
sftp.put(data_tar, '/tmp/cinebox-sync/cinebox-sync-data.tar.gz')
print(f"Uploaded data archive in {time.time() - t0:.1f}s")
if app_tar:
    t1 = time.time()
    sftp.put(app_tar, '/tmp/cinebox-sync/cinebox-app.tar.gz')
    print(f"Uploaded app archive in {time.time() - t1:.1f}s")
sftp.close()

# Extract data into staging dir first, then copy delta media live (zero downtime)
run("tar -xzf /tmp/cinebox-sync/cinebox-sync-data.tar.gz -C /tmp/cinebox-sync/data")
run(f"if [ -d /tmp/cinebox-sync/data/media ]; then cp -rn /tmp/cinebox-sync/data/media/. '{rd}/data/media/'; fi")

# Brief atomic app/DB/config swap + PM2 restart (never touch fan_score or other apps)
ro_prefix = "READ_ONLY_MODE=true " if read_only else ""
app_extract_cmd = (
    f"rm -rf '{rd}/apps/web/dist' '{rd}/apps/server/dist' '{rd}/packages/shared/dist' && tar -xzf /tmp/cinebox-sync/cinebox-app.tar.gz -C '{rd}'"
    if app_tar
    else ""
)
swap_cmd = f"""
set -e
if pm2 describe cinebox >/dev/null 2>&1; then
  pm2 stop cinebox >/dev/null
fi
{app_extract_cmd}
rm -f '{rd}/data/cinebox.db-wal' '{rd}/data/cinebox.db-shm'
cp -f /tmp/cinebox-sync/data/cinebox.db '{rd}/data/cinebox.db'
cp -f /tmp/cinebox-sync/data/config.json '{rd}/data/config.json'
chmod 600 '{rd}/data/config.json'
if pm2 describe cinebox >/dev/null 2>&1; then
  pm2 delete cinebox >/dev/null
fi
{ro_prefix}pm2 start '{rd}/apps/server/dist/index.js' --name cinebox --cwd '{rd}/apps/server' --max-memory-restart 512M >/dev/null
sleep 2
pm2 save >/dev/null
rm -rf /tmp/cinebox-sync
echo "=== REMOTE HEALTH ==="
curl -sS http://127.0.0.1:3456/api/health; echo ""
echo "=== REMOTE DB COUNTS ==="
node --input-type=module -e "
import {{ DatabaseSync }} from 'node:sqlite';
const db = new DatabaseSync('{rd}/data/cinebox.db', {{ readOnly: true }});
console.log(JSON.stringify({{
  media_items: db.prepare('SELECT COUNT(*) AS c FROM media_items').get().c,
  people: db.prepare('SELECT COUNT(*) AS c FROM people').get().c,
  media_videos: db.prepare('SELECT COUNT(*) AS c FROM media_videos').get().c,
}}));
db.close();
"
echo "=== REMOTE MEDIA COUNT ==="
find '{rd}/data/media' -type f | wc -l
echo "=== PM2 LIST ==="
pm2 jlist | node -e "const fs=require('fs'); const arr=JSON.parse(fs.readFileSync(0,'utf8')); console.log(JSON.stringify(arr.map(p=>({{name:p.name,status:p.pm2_env.status,readOnly:p.pm2_env.READ_ONLY_MODE||null,memMB:Math.round(p.monit.memory/1024/1024)}}))));"
"""
run(swap_cmd, timeout=90)
client.close()
`,
      {
        SSH_HOST: deploy.host,
        SSH_PORT: String(deploy.port),
        SSH_USER: deploy.user,
        SSH_PASS: deploy.password,
        REMOTE_DIR: deploy.remoteDir,
        DATA_TAR: dataTar,
        APP_TAR: appTar,
        READ_ONLY: deploy.readOnly ? 'true' : 'false',
      }
    );

    console.log(applyOut.trim());
    console.log('[sync] DONE.');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main();
