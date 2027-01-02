import { Hono } from 'hono';
import type { ConfigManager } from '../config.js';
import type { CineboxDb } from '../db/index.js';
import { curateHomePayload } from '../services/home-curator.js';
import { parseExcludeIds, pickTonightInteractive, resolveCuratedDay } from '../services/tonight-picker.js';
import { getCurrentUserId } from './auth.js';

export function createHomeRoutes(db: CineboxDb, configManager?: ConfigManager): Hono {
  const app = new Hono();

  app.get('/home', (c) => {
    const q = c.req.query();
    const userId = getCurrentUserId(c);
    const payload = curateHomePayload(db, {
      rawDay: q.day,
      rawSeed: q.seed,
      readOnly: configManager?.readOnly ?? false,
      userId,
    });
    return c.json(payload);
  });

  app.get('/home/tonight', (c) => {
    const q = c.req.query();
    const userId = getCurrentUserId(c);
    const curatedDay = resolveCuratedDay(q.day);
    const result = pickTonightInteractive(db, {
      mood: q.mood,
      excludeIds: parseExcludeIds(q.exclude),
      curatedDay,
      readOnly: configManager?.readOnly ?? false,
      userId,
    });
    return c.json(result);
  });

  return app;
}
