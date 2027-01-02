import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const DB_PATH = path.join(DATA_DIR, 'cinebox.db');
const CFG_PATH = path.join(DATA_DIR, 'config.json');
const DEPLOY_CFG_PATH = path.join(DATA_DIR, 'deploy.json');

function expandHome(filePath) {
  if (!filePath) return '';
  if (filePath.startsWith('~/') || filePath.startsWith('~\\')) {
    return path.join(os.homedir(), filePath.slice(2));
  }
  return filePath;
}

function shQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function loadDeployConfig({ allowIncomplete = false } = {}) {
  let fileCfg = {};
  if (fs.existsSync(DEPLOY_CFG_PATH)) {
    fileCfg = JSON.parse(fs.readFileSync(DEPLOY_CFG_PATH, 'utf-8'));
  }
  const host = (process.env.CINEBOX_DEPLOY_HOST || fileCfg.host || '').trim();
  const port = Number(process.env.CINEBOX_DEPLOY_PORT || fileCfg.port || 22) || 22;
  const user = (process.env.CINEBOX_DEPLOY_USER || fileCfg.user || '').trim();
  const password = process.env.CINEBOX_DEPLOY_PASS || fileCfg.password || '';
  const identityFile = expandHome(
    (process.env.CINEBOX_DEPLOY_KEY || fileCfg.identityFile || '').trim()
  );
  const remoteDir = (process.env.CINEBOX_DEPLOY_DIR || fileCfg.remoteDir || '/opt/cinebox').trim();
  const readOnlyEnv = process.env.CINEBOX_DEPLOY_READ_ONLY;
  const readOnly =
    readOnlyEnv !== undefined
      ? ['1', 'true', 'yes'].includes(readOnlyEnv.trim().toLowerCase())
      : fileCfg.readOnly !== false;

  const hasAuth = Boolean(password || identityFile);
  if (!allowIncomplete && (!host || !user || !hasAuth)) {
    throw new Error(
      `Missing deploy credentials. Create gitignored ${DEPLOY_CFG_PATH} with { "host", "port", "user", "password" (or "identityFile"), "remoteDir", "readOnly": true } or set CINEBOX_DEPLOY_* env vars.`
    );
  }
  if (identityFile && !allowIncomplete && !fs.existsSync(identityFile)) {
    throw new Error(`SSH identityFile not found: ${identityFile}`);
  }
  return { host, port, user, password, identityFile, remoteDir, readOnly };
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

function hasExecutable(cmd) {
  const probe = spawnSync(cmd, ['-V'], { stdio: 'ignore' });
  return !probe.error;
}

function findPythonWithParamiko() {
  for (const bin of ['python', 'python3']) {
    const res = spawnSync(bin, ['-c', 'import paramiko'], { stdio: 'ignore' });
    if (!res.error && res.status === 0) return bin;
  }
  return null;
}

function resolveTransport(deploy) {
  const hasOpenSsh = hasExecutable('ssh') && hasExecutable('scp');
  // Prefer native OpenSSH on macOS/Linux (password via SSH_ASKPASS or key) and on Windows when using a key.
  if (hasOpenSsh && (process.platform !== 'win32' || Boolean(deploy.identityFile))) {
    return 'openssh';
  }
  const pythonBin = findPythonWithParamiko();
  if (pythonBin) {
    return `paramiko:${pythonBin}`;
  }
  if (hasOpenSsh) {
    return 'openssh';
  }
  throw new Error(
    'No usable SSH transport found. Install OpenSSH (ssh/scp) or Python paramiko.'
  );
}

function createAskPassScript(tmpRoot) {
  const askPassPath = path.join(tmpRoot, 'askpass.sh');
  fs.writeFileSync(
    askPassPath,
    '#!/bin/sh\nprintf \'%s\\n\' "$CINEBOX_SSH_ASKPASS_SECRET"\n',
    { mode: 0o700 }
  );
  return askPassPath;
}

function buildSshEnv(deploy, tmpRoot) {
  const env = { ...process.env };
  if (!deploy.identityFile && deploy.password) {
    env.SSH_ASKPASS = createAskPassScript(tmpRoot);
    env.SSH_ASKPASS_REQUIRE = 'force';
    env.DISPLAY = 'none';
    env.CINEBOX_SSH_ASKPASS_SECRET = deploy.password;
  }
  return env;
}

function buildCommonSshOpts(deploy) {
  const opts = [
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'ConnectTimeout=15',
    '-o', 'ServerAliveInterval=15',
    '-o', 'ServerAliveCountMax=3',
  ];
  if (deploy.identityFile) {
    opts.push('-i', deploy.identityFile, '-o', 'BatchMode=yes');
  } else {
    opts.push('-o', 'NumberOfPasswordPrompts=1');
  }
  return opts;
}

function runPython(pythonBin, script, envExtras) {
  const res = spawnSync(pythonBin, ['-'], {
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

function createTransport(deploy, transportName, tmpRoot) {
  if (transportName === 'openssh') {
    const sshEnv = buildSshEnv(deploy, tmpRoot);
    const commonOpts = buildCommonSshOpts(deploy);
    const target = `${deploy.user}@${deploy.host}`;

    return {
      execRemote(script, timeoutSec = 120) {
        const res = spawnSync(
          'ssh',
          ['-p', String(deploy.port), ...commonOpts, target, 'bash -s'],
          {
            cwd: ROOT,
            input: script,
            encoding: 'utf-8',
            env: sshEnv,
            timeout: timeoutSec * 1000,
            maxBuffer: 20 * 1024 * 1024,
          }
        );
        if (res.error) throw res.error;
        if (res.stdout && res.stdout.trim()) process.stdout.write(res.stdout);
        if (res.stderr && res.stderr.trim()) process.stderr.write(res.stderr);
        if (res.status !== 0) {
          throw new Error(`Remote SSH command failed (${res.status})`);
        }
        return res.stdout || '';
      },
      uploadFile(localPath, remotePath, timeoutSec = 180) {
        const t0 = Date.now();
        const res = spawnSync(
          'scp',
          ['-P', String(deploy.port), ...commonOpts, localPath, `${target}:${remotePath}`],
          {
            cwd: ROOT,
            encoding: 'utf-8',
            env: sshEnv,
            timeout: timeoutSec * 1000,
            maxBuffer: 10 * 1024 * 1024,
          }
        );
        if (res.error) throw res.error;
        if (res.status !== 0) {
          throw new Error(
            `SCP upload failed (${res.status}): ${localPath}\n${res.stderr || res.stdout || ''}`
          );
        }
        const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(`[sync] Uploaded ${path.basename(localPath)} in ${elapsed}s`);
      },
    };
  }

  const pythonBin = transportName.slice('paramiko:'.length);
  const baseEnv = {
    SSH_HOST: deploy.host,
    SSH_PORT: String(deploy.port),
    SSH_USER: deploy.user,
    SSH_PASS: deploy.password || '',
    SSH_KEY: deploy.identityFile || '',
  };

  return {
    execRemote(script, timeoutSec = 120) {
      const out = runPython(
        pythonBin,
        `
import os, sys, paramiko
client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
kwargs = dict(hostname=os.environ['SSH_HOST'], port=int(os.environ['SSH_PORT']), username=os.environ['SSH_USER'], timeout=15)
if os.environ.get('SSH_KEY'):
    kwargs['key_filename'] = os.environ['SSH_KEY']
else:
    kwargs['password'] = os.environ['SSH_PASS']
client.connect(**kwargs)
cmd = os.environ['REMOTE_CMD']
stdin, stdout, stderr = client.exec_command(cmd, timeout=int(os.environ['REMOTE_TIMEOUT']))
out = stdout.read().decode('utf-8', errors='replace')
err = stderr.read().decode('utf-8', errors='replace')
code = stdout.channel.recv_exit_status()
client.close()
if out.strip():
    print(out.strip())
if err.strip():
    print(err.strip(), file=sys.stderr)
if code != 0:
    raise RuntimeError(f"Remote cmd failed ({code})")
`,
        { ...baseEnv, REMOTE_CMD: script, REMOTE_TIMEOUT: String(timeoutSec) }
      );
      if (out && out.trim()) process.stdout.write(out);
      return out;
    },
    uploadFile(localPath, remotePath) {
      const out = runPython(
        pythonBin,
        `
import os, time, paramiko
client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
kwargs = dict(hostname=os.environ['SSH_HOST'], port=int(os.environ['SSH_PORT']), username=os.environ['SSH_USER'], timeout=15)
if os.environ.get('SSH_KEY'):
    kwargs['key_filename'] = os.environ['SSH_KEY']
else:
    kwargs['password'] = os.environ['SSH_PASS']
client.connect(**kwargs)
sftp = client.open_sftp()
t0 = time.time()
sftp.put(os.environ['LOCAL_PATH'], os.environ['REMOTE_PATH'])
print(f"[sync] Uploaded {os.path.basename(os.environ['LOCAL_PATH'])} in {time.time() - t0:.1f}s")
sftp.close()
client.close()
`,
        { ...baseEnv, LOCAL_PATH: localPath, REMOTE_PATH: remotePath }
      );
      if (out.trim()) console.log(out.trim());
    },
  };
}

function buildSwapScript({ remoteDir, readOnly, hasData, hasApp }) {
  const rd = shQuote(remoteDir);
  const roPrefix = readOnly ? 'READ_ONLY_MODE=true TRUST_PROXY=true ' : '';

  const mediaCopyCmd = hasData
    ? `tar -xzf /tmp/cinebox-sync/cinebox-sync-data.tar.gz -C /tmp/cinebox-sync/data
if [ -d /tmp/cinebox-sync/data/media ]; then cp -rn /tmp/cinebox-sync/data/media/. ${rd}/data/media/; fi`
    : '';

  const appExtractCmd = hasApp
    ? `rm -rf ${rd}/apps/web/dist ${rd}/apps/server/dist ${rd}/packages/shared/dist
tar -xzf /tmp/cinebox-sync/cinebox-app.tar.gz -C ${rd}`
    : '';

  const dbSwapCmd = hasData
    // Safety invariant: cloud sync only swaps cinebox.db and config.json; NEVER touches userdata/user_data.db*
    ? `rm -f ${rd}/data/cinebox.db-wal ${rd}/data/cinebox.db-shm
cp -f /tmp/cinebox-sync/data/cinebox.db ${rd}/data/cinebox.db
cp -f /tmp/cinebox-sync/data/config.json ${rd}/data/config.json
chmod 600 ${rd}/data/config.json`
    : '';

  return `
set -e
${mediaCopyCmd}
if pm2 describe cinebox >/dev/null 2>&1; then
  pm2 stop cinebox >/dev/null
fi
${appExtractCmd}
${dbSwapCmd}
if pm2 describe cinebox >/dev/null 2>&1; then
  pm2 delete cinebox >/dev/null
fi
${roPrefix}pm2 start ${rd}/apps/server/dist/index.js --name cinebox --cwd ${rd}/apps/server --max-memory-restart 512M >/dev/null
sleep 2
pm2 save >/dev/null
rm -rf /tmp/cinebox-sync
echo "=== REMOTE HEALTH ==="
curl -sS http://127.0.0.1:3456/api/health; echo ""
echo "=== REMOTE DB COUNTS ==="
node --input-type=module -e '
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.argv[1], { readOnly: true });
console.log(JSON.stringify({
  media_items: db.prepare("SELECT COUNT(*) AS c FROM media_items").get().c,
  people: db.prepare("SELECT COUNT(*) AS c FROM people").get().c,
  media_videos: db.prepare("SELECT COUNT(*) AS c FROM media_videos").get().c,
}));
db.close();
' ${shQuote(`${remoteDir}/data/cinebox.db`)}
echo "=== REMOTE MEDIA COUNT ==="
find ${rd}/data/media -type f | wc -l
echo "=== PM2 LIST ==="
pm2 jlist | node -e "const fs=require('fs'); const arr=JSON.parse(fs.readFileSync(0,'utf8')); console.log(JSON.stringify(arr.map(p=>({name:p.name,status:p.pm2_env.status,readOnly:p.pm2_env.READ_ONLY_MODE||null,memMB:Math.round(p.monit.memory/1024/1024)}))));"
`;
}

function packArchive(tarCmd, args) {
  const env =
    process.platform === 'darwin'
      ? { ...process.env, COPYFILE_DISABLE: '1' }
      : process.env;
  runCmd(tarCmd, args, { env });
}

function assertCleanAppArchive(tarCmd, appTar) {
  const res = runCmd(tarCmd, ['-tzf', appTar], { capture: true });
  const entries = (res.stdout || '').split(/\r?\n/).filter(Boolean);
  const appleDouble = entries.filter((e) => /(^|\/)\._/.test(e));
  if (appleDouble.length > 0) {
    throw new Error(
      `Unexpected macOS AppleDouble entries in app archive: ${appleDouble.slice(0, 5).join(', ')}`
    );
  }
  return entries.length;
}

async function main() {
  const argv = new Set(process.argv.slice(2));
  const appOnly = argv.has('--app-only');
  const shouldWarm = argv.has('--warm');
  const withMedia = argv.has('--with-media') || shouldWarm;
  const withApp = argv.has('--with-app') || appOnly;
  const noBuild = argv.has('--no-build');
  const dryRun = argv.has('--dry-run');

  if (appOnly && (argv.has('--with-media') || shouldWarm)) {
    throw new Error('Cannot combine --app-only with --with-media or --warm.');
  }

  const deploy = loadDeployConfig({ allowIncomplete: dryRun });
  const transportName = dryRun
    ? process.platform !== 'win32' || Boolean(deploy.identityFile)
      ? hasExecutable('ssh') && hasExecutable('scp')
        ? 'openssh'
        : 'unavailable'
      : findPythonWithParamiko()
        ? `paramiko:${findPythonWithParamiko()}`
        : hasExecutable('ssh') && hasExecutable('scp')
          ? 'openssh'
          : 'unavailable'
    : resolveTransport(deploy);

  if (withApp && !noBuild) {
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

  const tarCmd = process.platform === 'win32' ? 'tar.exe' : 'tar';
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-sync-'));
  const stageDir = path.join(tmpRoot, 'stage');
  fs.mkdirSync(stageDir, { recursive: true });

  try {
    let dataTar = '';
    if (!appOnly) {
      if (!fs.existsSync(DB_PATH)) {
        throw new Error(
          `Local SQLite database not found at ${DB_PATH}. For code-only deploys (e.g. from macOS), pass --app-only.`
        );
      }

      // 1. Consistent SQLite snapshot via VACUUM INTO
      const { DatabaseSync } = await import('node:sqlite');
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
      if (withMedia && !dryRun) {
        const transport = createTransport(deploy, transportName, tmpRoot);
        console.log('[sync] Listing existing media files on remote server...');
        const rd = shQuote(deploy.remoteDir);
        const remoteListOut = transport.execRemote(
          `mkdir -p ${rd}/data/media && cd ${rd}/data/media && find . -type f | sed 's|^\\./||'`,
          30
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
          console.log(
            `[sync] Staged ${deltaFiles.length} delta files (${(deltaBytes / 1024 / 1024).toFixed(2)} MB)`
          );
        }
      } else if (!withMedia) {
        console.log('[sync] DB + config only mode (pass --with-media to also upload local media files)');
      }

      dataTar = path.join(tmpRoot, 'cinebox-sync-data.tar.gz');
      packArchive(tarCmd, ['-czf', dataTar, '-C', stageDir, '.']);
      console.log(
        `[sync] Packed data archive: ${(fs.statSync(dataTar).size / 1024 / 1024).toFixed(2)} MB`
      );
    } else {
      console.log('[sync] App-only mode: remote data/ (DB, config, media) will NOT be modified.');
    }

    let appTar = '';
    if (withApp) {
      appTar = path.join(tmpRoot, 'cinebox-app.tar.gz');
      packArchive(tarCmd, [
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
      const entryCount = assertCleanAppArchive(tarCmd, appTar);
      console.log(
        `[sync] Packed app archive: ${(fs.statSync(appTar).size / 1024 / 1024).toFixed(2)} MB (${entryCount} entries, 0 AppleDouble)`
      );
    }

    const swapScript = buildSwapScript({
      remoteDir: deploy.remoteDir,
      readOnly: deploy.readOnly,
      hasData: Boolean(dataTar),
      hasApp: Boolean(appTar),
    });

    if (dryRun) {
      console.log(
        '[sync] DRY RUN summary:',
        JSON.stringify({
          platform: process.platform,
          mode: appOnly ? 'app-only' : withApp ? 'data+app' : 'data-only',
          transport: transportName,
          authMode: deploy.identityFile ? 'identityFile' : deploy.password ? 'password' : 'unconfigured',
          remoteDir: deploy.remoteDir,
          readOnly: deploy.readOnly,
          touchesRemoteDb: Boolean(dataTar),
          touchesRemoteConfig: Boolean(dataTar),
        })
      );
      console.log('[sync] DRY RUN OK.');
      return;
    }

    // Upload & apply atomically on remote server
    console.log(`[sync] Uploading archive(s) via ${transportName} and applying on server...`);
    const transport = createTransport(deploy, transportName, tmpRoot);
    transport.execRemote(
      dataTar
        ? 'rm -rf /tmp/cinebox-sync && mkdir -p /tmp/cinebox-sync /tmp/cinebox-sync/data'
        : 'rm -rf /tmp/cinebox-sync && mkdir -p /tmp/cinebox-sync',
      30
    );
    if (dataTar) {
      transport.uploadFile(dataTar, '/tmp/cinebox-sync/cinebox-sync-data.tar.gz', 180);
    }
    if (appTar) {
      transport.uploadFile(appTar, '/tmp/cinebox-sync/cinebox-app.tar.gz', 180);
    }
    transport.execRemote(swapScript, 90);
    console.log('[sync] DONE.');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

await main();
