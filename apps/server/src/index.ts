import { serve } from '@hono/node-server';
import cron from 'node-cron';
import { createCineboxApp } from './app.js';

const { app, configManager, tmdb, jobWorker } = createCineboxApp();
const port = configManager.get().port;

// Start persistent single-concurrency background job queue (AI refine + snowball recommendations)
jobWorker.start(2000);

// Daily incremental sync at 04:00 local time (only runs when TMDB key is configured)
cron.schedule('0 4 * * *', () => {
  void tmdb.runDailySync();
});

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
