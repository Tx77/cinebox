import { Hono } from 'hono';
import type { ConfigManager } from '../config.js';
import type { CineboxDb } from '../db/index.js';
import { curateDiscoverPayload, resolveDiscoverCollection } from '../services/discover-curator.js';
import { getCurrentUserId } from './auth.js';

export function createDiscoverRoutes(db: CineboxDb, configManager?: ConfigManager): Hono {
  const app = new Hono();

  app.get('/discover', (c) => {
    const q = c.req.query();
    const userId = getCurrentUserId(c);
    const exclude = q.exclude
      ? q.exclude
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && s.length <= 96)
          .slice(0, 12)
      : undefined;
    const payload = curateDiscoverPayload(db, {
      rawDay: q.day,
      rawSeed: q.seed,
      exclude,
      readOnly: configManager?.readOnly ?? false,
      userId,
    });
    return c.json(payload);
  });

  app.get('/discover/collections/:slug', (c) => {
    const slug = c.req.param('slug');
    const q = c.req.query();
    const userId = getCurrentUserId(c);
    const detail = resolveDiscoverCollection(db, slug, {
      rawDay: q.day,
      readOnly: configManager?.readOnly ?? false,
      userId,
    });
    if (!detail) {
      return c.json({ error: 'Collection not found' }, 404);
    }
    return c.json(detail);
  });

  return app;
}
