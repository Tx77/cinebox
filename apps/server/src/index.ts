import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { serve } from '@hono/node-server';
import cron from 'node-cron';
import { createCineboxApp } from './app.js';
import { WORKSPACE_ROOT } from './config.js';
import { enforceMediaCacheCap } from './services/media-cache.js';
import {
  hasAwardBodySeeded,
  hasOscarsSeeded,
  importAwardSeed,
  importOscarsSeed,
} from './services/awards-seed.js';
import { isInAwardWindow } from './services/awards-sync.js';

const { app, db, configManager, tmdb, jobWorker, quota, awardsSync } = createCineboxApp();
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

  awardsSync.setOnSyncCompleted(({ added }) => {
    if (added > 0 && process.env.AUTO_CLOUD_SYNC === 'true') {
      triggerCloudSync();
    }
  });

  // Idempotent 1996-2026 Oscars static baseline seed on first writable boot
  if (!hasOscarsSeeded(db)) {
    try {
      const seedSummary = importOscarsSeed(db);
      console.log(
        `[Cinebox] Oscars baseline seeded: ${seedSummary.ceremoniesUpserted} ceremonies, ${seedSummary.awardsInserted} awards`
      );
    } catch (err) {
      console.warn('[Cinebox] Oscars baseline seed skipped:', err instanceof Error ? err.message : err);
    }
  }

  // Idempotent 1996-2026 Emmys static baseline seed on first writable boot
  if (!hasAwardBodySeeded(db, 'emmys')) {
    try {
      const seedSummary = importAwardSeed(db, 'emmys');
      console.log(
        `[Cinebox] Emmys baseline seeded: ${seedSummary.ceremoniesUpserted} ceremonies, ${seedSummary.awardsInserted} awards`
      );
    } catch (err) {
      console.warn('[Cinebox] Emmys baseline seed skipped:', err instanceof Error ? err.message : err);
    }
  }

  // Idempotent 1996-2026 Golden Globes static baseline seed on first writable boot
  if (!hasAwardBodySeeded(db, 'golden_globes')) {
    try {
      const seedSummary = importAwardSeed(db, 'golden_globes');
      console.log(
        `[Cinebox] Golden Globes baseline seeded: ${seedSummary.ceremoniesUpserted} ceremonies, ${seedSummary.awardsInserted} awards`
      );
    } catch (err) {
      console.warn('[Cinebox] Golden Globes baseline seed skipped:', err instanceof Error ? err.message : err);
    }
  }

  // Start persistent single-concurrency background job queue (AI refine + snowball recommendations + ratings + awards)
  jobWorker.start(2000);

  // Smart startup catch-up: wait for local proxy readiness with retries at 45s / 3m / 8m.
  // Check DB logs BEFORE probing TMDB so restarts on the same day emit zero API requests.
  let catchupStarted = false;
  let awardsCatchupDone = false;
  const retryDelaysMs = [45_000, 180_000, 480_000];
  for (const delay of retryDelaysMs) {
    const timer = setTimeout(async () => {
      // Awards window / monthly catch-up (checks DB status first -> zero requests when already finalized or synced today)
      if (!awardsCatchupDone) {
        const now = new Date();
        const curYear = now.getFullYear();
        let attempted = false;
        let allDone = true;
        for (const body of ['oscars', 'emmys', 'golden_globes'] as const) {
          const shouldCheck =
            curYear >= 2027 &&
            (isInAwardWindow(body, now) || now.getDate() === 1) &&
            !awardsSync.isCeremonyFinalized(curYear, body) &&
            !awardsSync.hasSyncedCeremonyToday(curYear, body);
          if (shouldCheck) {
            attempted = true;
            const res = await awardsSync.syncCeremony(curYear, { body }).catch(() => null);
            if (!res || res.source === 'skipped') allDone = false;
          }
        }
        if (!attempted || allDone) awardsCatchupDone = true;
      }

      if (catchupStarted) return;
      const cfg = configManager.get();
      const needSync = !tmdb.hasSyncedToday();
      const needExpand =
        cfg.limits.autoExpandDaily &&
        !tmdb.hasExpandedToday() &&
        (tmdb.getRealMediaCount() < cfg.limits.maxLibraryItems || tmdb.hasPendingAwardMedia());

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

  // Oscars, Emmys & Golden Globes annual auto-catchup at 03:20 (staggered before 04:00 library expansion)
  // Golden Globes: Jan 1–20; Oscars: Feb 25–Mar 31; Emmys: Sep 10–30; 1st of other months for late metadata alignment.
  cron.schedule('20 3 * * *', async () => {
    const now = new Date();
    const curYear = now.getFullYear();
    if (curYear < 2027) return;
    for (const body of ['oscars', 'emmys', 'golden_globes'] as const) {
      if (!isInAwardWindow(body, now) && now.getDate() !== 1) continue;
      if (awardsSync.isCeremonyFinalized(curYear, body) || awardsSync.hasSyncedCeremonyToday(curYear, body)) continue;
      try {
        await awardsSync.syncCeremony(curYear, { body });
      } catch (err) {
        console.warn(`[Cinebox] Scheduled ${body} sync failed:`, err instanceof Error ? err.message : err);
      }
    }
  });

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
      (tmdb.getRealMediaCount() < cfg.limits.maxLibraryItems || tmdb.hasPendingAwardMedia())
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
