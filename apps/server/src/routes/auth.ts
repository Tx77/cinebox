import crypto from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { Hono } from 'hono';
import type { ConfigManager } from '../config.js';

const COOKIE_NAME = 'cinebox_session';

function deriveToken(password: string): string {
  return crypto.createHash('sha256').update(`cinebox:${password}`).digest('hex');
}

export function createAuthMiddleware(configManager: ConfigManager): MiddlewareHandler {
  return async (c, next) => {
    const password = configManager.get().authPassword;
    if (!password) {
      await next();
      return;
    }

    const reqPath = c.req.path;
    if (
      reqPath === '/api/health' ||
      reqPath.startsWith('/api/auth/')
    ) {
      await next();
      return;
    }

    const token = getCookie(c, COOKIE_NAME);
    const expected = deriveToken(password);
    if (token === expected) {
      await next();
      return;
    }

    return c.json({ error: 'Unauthorized', authRequired: true }, 401);
  };
}

export function createReadOnlyMiddleware(configManager: ConfigManager): MiddlewareHandler {
  return async (c, next) => {
    if (!configManager.readOnly) {
      await next();
      return;
    }

    const reqPath = c.req.path;
    if (reqPath === '/api/health' || reqPath.startsWith('/api/auth/')) {
      await next();
      return;
    }

    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      return c.json({ error: '当前为只读展示模式，已禁用写入与管理操作', readOnly: true }, 403);
    }

    if (reqPath.startsWith('/api/admin/') || reqPath.startsWith('/api/tmdb/')) {
      return c.json({ error: '当前为只读展示模式，已禁用管理与联网拉取接口', readOnly: true }, 403);
    }

    await next();
  };
}

export function createAuthRoutes(configManager: ConfigManager): Hono {
  const app = new Hono();

  app.get('/auth/me', (c) => {
    const password = configManager.get().authPassword;
    if (!password) {
      return c.json({ authEnabled: false, authenticated: true, readOnly: configManager.readOnly });
    }
    const token = getCookie(c, COOKIE_NAME);
    return c.json({
      authEnabled: true,
      authenticated: token === deriveToken(password),
      readOnly: configManager.readOnly,
    });
  });

  app.post('/auth/login', async (c) => {
    const password = configManager.get().authPassword;
    if (!password) return c.json({ ok: true, authenticated: true });

    const body = (await c.req.json().catch(() => ({}))) as { password?: string };
    if (body.password !== password) {
      return c.json({ error: '访问口令错误' }, 401);
    }

    setCookie(c, COOKIE_NAME, deriveToken(password), {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
    });
    return c.json({ ok: true, authenticated: true });
  });

  app.post('/auth/logout', (c) => {
    deleteCookie(c, COOKIE_NAME, { path: '/' });
    return c.json({ ok: true });
  });

  return app;
}
