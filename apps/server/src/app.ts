import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { WORKSPACE_ROOT, ConfigManager } from './config.js';
import { openDatabase, type CineboxDb } from './db/index.js';
import { TmdbService } from './services/tmdb.js';
import { AiService } from './services/ai.js';
import { JobWorker } from './services/job-worker.js';
import { cacheRemoteImage, resolveMediaFilePath, type MediaBucket } from './services/media-cache.js';
import { createAuthMiddleware, createAuthRoutes } from './routes/auth.js';
import { createAdminRoutes } from './routes/admin.js';
import { createHomeRoutes } from './routes/home.js';
import { createCatalogRoutes } from './routes/catalog.js';
import { createMediaRoutes } from './routes/media.js';
import { createListsRoutes } from './routes/lists.js';
import { createPeopleRoutes } from './routes/people.js';
import { createSearchRoutes } from './routes/search.js';

export interface CineboxAppContext {
  app: Hono;
  db: CineboxDb;
  configManager: ConfigManager;
  tmdb: TmdbService;
  ai: AiService;
  jobWorker: JobWorker;
}

const MIME_MAP: Record<string, string> = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

function getMime(filePath: string): string {
  return MIME_MAP[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

export function createCineboxApp(opts: { dataDir?: string } = {}): CineboxAppContext {
  const configManager = new ConfigManager(opts.dataDir);
  const db = openDatabase(configManager.dbPath);
  const tmdb = new TmdbService(db, configManager);
  const ai = new AiService(db, configManager);
  const jobWorker = new JobWorker(db, configManager, tmdb, ai);

  const app = new Hono();

  app.use(
    '/api/*',
    cors({
      origin: (origin) => origin || '*',
      credentials: true,
    })
  );

  app.use('/api/*', createAuthMiddleware(configManager));

  // Mount API routes
  const api = new Hono();
  api.route('/', createAuthRoutes(configManager));
  api.route('/', createAdminRoutes(db, configManager, tmdb, ai, jobWorker));
  api.route('/', createHomeRoutes(db));
  api.route('/', createCatalogRoutes(db));
  api.route('/', createMediaRoutes(db, tmdb, ai, jobWorker, configManager));
  api.route('/', createListsRoutes(db));
  api.route('/', createPeopleRoutes(db, tmdb));
  api.route('/', createSearchRoutes(db, tmdb));

  app.route('/api', api);

  // Serve cached local media with pull-through caching for remote TMDB assets.
  // Numeric SPA detail routes like /media/1 fall through to index.html.
  app.get('/media/*', async (c, next) => {
    const rel = c.req.path.replace(/^\/media\//, '');
    if (/^\d+$/.test(rel)) {
      await next();
      return;
    }
    const full = resolveMediaFilePath(configManager.mediaDir, rel);
    if (!full) return c.text('Forbidden', 403);

    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      const data = fs.readFileSync(full);
      return c.body(data, 200, {
        'Content-Type': getMime(full),
        'Cache-Control': 'public, max-age=2592000, immutable',
      });
    }

    // Attempt pull-through cache from DB remote path records
    const parts = rel.split('/');
    const bucket = parts[0] as MediaBucket;
    if (bucket === 'backdrop' || bucket === 'poster' || bucket === 'profile') {
      const column = bucket === 'backdrop' ? 'backdrop' : bucket === 'poster' ? 'poster' : 'profile';
      const table = bucket === 'profile' ? 'people' : 'media_items';
      const row = db
        .prepare(`SELECT ${column}_remote AS remote FROM ${table} WHERE ${column}_path = ? LIMIT 1`)
        .get(rel) as { remote: string | null } | undefined;

      if (row?.remote) {
        const cached = await cacheRemoteImage(
          configManager.mediaDir,
          row.remote,
          bucket,
          configManager.get().proxyUrl
        );
        if (cached) {
          const cachedFull = resolveMediaFilePath(configManager.mediaDir, cached.localPath);
          if (cachedFull && fs.existsSync(cachedFull)) {
            if (bucket !== 'profile' && (cached.blurhash || cached.dominantColor)) {
              db.prepare(
                `UPDATE media_items
                 SET blurhash = COALESCE(blurhash, ?), dominant_color = COALESCE(dominant_color, ?)
                 WHERE ${column}_path = ?`
              ).run(cached.blurhash, cached.dominantColor, rel);
            }
            const data = fs.readFileSync(cachedFull);
            return c.body(data, 200, {
              'Content-Type': 'image/webp',
              'Cache-Control': 'public, max-age=2592000, immutable',
            });
          }
        }
      }
    }

    return c.text('Not found', 404);
  });

  // Production static hosting for built web app (single-port LAN / cloud mode)
  const webDist = path.join(WORKSPACE_ROOT, 'apps', 'web', 'dist');
  app.get('*', (c) => {
    if (c.req.path.startsWith('/api/')) return c.json({ error: 'Not found' }, 404);
    if (!fs.existsSync(webDist)) {
      return c.text('Cinebox server is running. Start Vite dev server or run pnpm build.', 200);
    }

    const cleanPath = c.req.path === '/' ? '/index.html' : c.req.path;
    const candidate = path.resolve(webDist, `.${cleanPath}`);
    if (candidate.startsWith(path.resolve(webDist)) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const data = fs.readFileSync(candidate);
      return c.body(data, 200, {
        'Content-Type': getMime(candidate),
        'Cache-Control': cleanPath.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
    }

    const indexHtml = path.join(webDist, 'index.html');
    if (fs.existsSync(indexHtml)) {
      return c.html(fs.readFileSync(indexHtml, 'utf-8'));
    }
    return c.text('Not found', 404);
  });

  return { app, db, configManager, tmdb, ai, jobWorker };
}
