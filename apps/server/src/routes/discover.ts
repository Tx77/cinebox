import { Hono } from 'hono';
import type { ConfigManager } from '../config.js';
import type { CineboxDb } from '../db/index.js';
import { curateDiscoverPayload } from '../services/discover-curator.js';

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

  return app;
}
