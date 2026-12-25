import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { serve } from '@hono/node-server';
import cron from 'node-cron';
import { createCineboxApp } from './app.js';
import { WORKSPACE_ROOT } from './config.js';
import { enforceMediaCacheCap } from './services/media-cache.js';

const { app, configManager, tmdb, jobWorker, quota } = createCineboxApp();
const port = configManager.get().port;

if (configManager.readOnly) {
  console.log('[Cinebox] Mode: READ-ONLY showcase (writes, sync, and admin endpoints disabled)');
} else {
  let cloudSyncInFlight = false;
  const triggerCloudSync = () => {
    if (cloudSyncInFlight) return;
    const deployCfg = path.join(configManager.dataDir, 'deploy.json');
    const syncScript = path.join(WORKSPACE_ROOT, 'scripts', 'sync-to-server.mjs');
    if (!fs.existsSync(deployCfg) || !fs.existsSync(syncScript)) return;

    cloudSyncInFlight = true;
    const logFile = path.join(configManager.dataDir, 'cloud-sync.log');
    console.log('[Cinebox] Auto-syncing new media & database to cloud server...');
    const outFd = fs.openSync(logFile, 'a');
    fs.writeSync(outFd, `\n--- [${new Date().toISOString()}] Auto cloud sync start ---\n`);

    const child = spawn(process.execPath, [syncScript, '--warm'], {
      cwd: WORKSPACE_ROOT,
      stdio: ['ignore', outFd, outFd],
      windowsHide: true,
    });
    child.on('exit', (code) => {
      cloudSyncInFlight = false;
      try {
        fs.writeSync(outFd, `--- [${new Date().toISOString()}] Exit code ${code} ---\n`);
        fs.closeSync(outFd);
      } catch {
        // ignore close error
      }
      console.log(`[Cinebox] Auto cloud sync finished (exit ${code})`);
    });
    child.on('error', () => {
      cloudSyncInFlight = false;
      try {
        fs.closeSync(outFd);
      } catch {
        // ignore close error
      }
    });
    child.unref();
  };

  tmdb.setOnExpandCompleted(({ added }) => {
    if (added > 0 && process.env.AUTO_CLOUD_SYNC === 'true') {
      triggerCloudSync();
    }
  });

  tmdb.setOnSyncCompleted(({ updated }) => {
    if (updated > 0 && process.env.AUTO_CLOUD_SYNC === 'true') {
      triggerCloudSync();
    }
  });

  // Start persistent single-concurrency background job queue (AI refine + snowball recommendations + ratings)
  jobWorker.start(2000);

  // Smart startup catch-up: wait for local proxy readiness with retries at 45s / 3m / 8m.
  // Check DB logs BEFORE probing TMDB so restarts on the same day emit zero API requests.
  let catchupStarted = false;
  const retryDelaysMs = [45_000, 180_000, 480_000];
  for (const delay of retryDelaysMs) {
    const timer = setTimeout(async () => {
      if (catchupStarted) return;
      const cfg = configManager.get();
      const needSync = !tmdb.hasSyncedToday();
      const needExpand =
        cfg.limits.autoExpandDaily &&
        !tmdb.hasExpandedToday() &&
        tmdb.getRealMediaCount() < cfg.limits.maxLibraryItems;

      if (!cfg.tmdbApiKey || (!needSync && !needExpand) || !quota.isAvailable('tmdb', 20)) {
        return;
      }
      const probe = await tmdb.testConnection().catch(() => ({ ok: false, message: 'unreachable' }));
      if (!probe.ok) {
        console.log(`[Cinebox] Startup expand deferred (proxy/TMDB not ready at ${delay / 1000}s)`);
        return;
      }
      catchupStarted = true;
      if (needSync) {
        await tmdb.runDailySync();
      }
      if (needExpand && !tmdb.hasExpandedToday() && quota.isAvailable('tmdb', 20)) {
        tmdb.startExpandLibrary({ limit: cfg.limits.expandBatchSize });
      }
    }, delay);
    timer.unref();
  }

  // Daily incremental sync + safe expansion + LRU media cache cap at 04:00 local time
  cron.schedule('0 4 * * *', async () => {
    const cfg = configManager.get();
    enforceMediaCacheCap(configManager.mediaDir, cfg.limits.mediaCacheMaxMb);
    if (cfg.tmdbApiKey && !tmdb.hasSyncedToday()) {
      await tmdb.runDailySync();
    }
    if (
      cfg.tmdbApiKey &&
      cfg.limits.autoExpandDaily &&
      !tmdb.hasExpandedToday() &&
      tmdb.getRealMediaCount() < cfg.limits.maxLibraryItems
    ) {
      tmdb.startExpandLibrary({ limit: cfg.limits.expandBatchSize });
    }
  });
}

serve(
  {
    fetch: app.fetch,
    port,
    hostname: '0.0.0.0',
  },
  (info) => {
    console.log(`[Cinebox] Server listening on http://0.0.0.0:${info.port}`);
    console.log(`[Cinebox] Data directory: ${configManager.dataDir}`);
  }
);
