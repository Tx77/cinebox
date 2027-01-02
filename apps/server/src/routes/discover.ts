import { Hono } from 'hono';
import type { ConfigManager } from '../config.js';
import type { CineboxDb } from '../db/index.js';
import { curateDiscoverPayload, resolveDiscoverCollection } from '../services/discover-curator.js';

export function createDiscoverRoutes(db: CineboxDb, configManager?: ConfigManager): Hono {
  const app = new Hono();

  app.get('/discover', (c) => {
    const q = c.req.query();
    const payload = curateDiscoverPayload(db, {
      rawDay: q.day,
      rawSeed: q.seed,
      readOnly: configManager?.readOnly ?? false,
    });
    return c.json(payload);
  });

  app.get('/discover/collections/:slug', (c) => {
    const slug = c.req.param('slug');
    const q = c.req.query();
    const detail = resolveDiscoverCollection(db, slug, {
      rawDay: q.day,
      readOnly: configManager?.readOnly ?? false,
    });
    if (!detail) {
      return c.json({ error: 'Collection not found' }, 404);
    }
    return c.json(detail);
  });

  return app;
}
