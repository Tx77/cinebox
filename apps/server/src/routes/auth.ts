import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AdminUserSummary, AuthMeResponse, AuthUser, InviteCodeEntry, RegistrationMode } from '@cinebox/shared';
import type { ConfigManager } from '../config.js';
import { withTransaction, type CineboxDb } from '../db/index.js';
import {
  AuthRateLimiter,
  SESSION_COOKIE_NAME,
  SESSION_TTL_DAYS,
  createAdminUserWithMigration,
  createSession,
  deleteSessionByToken,
  generateInviteCode,
  getRegistrationMode,
  getUserCount,
  hashPassword,
  resolveSession,
  safeTokenEquals,
  setRegistrationMode,
  toPublicUser,
  verifyPassword,
  type RawUserRow,
} from '../services/auth.js';

export type AppVariables = {
  user: AuthUser | null;
  sessionId: number | null;
};

export function getCurrentUser(c: Context): AuthUser | null {
  return (c.get('user' as never) as AuthUser | null | undefined) ?? null;
}

export function getCurrentUserId(c: Context): number | null {
  return getCurrentUser(c)?.id ?? null;
}

export function getCurrentSessionId(c: Context): number | null {
  return (c.get('sessionId' as never) as number | null | undefined) ?? null;
}

function getAllowedOriginsEnv(): string[] {
  return (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h === '[::1]' ||
    /^192\.168\.\d+\.\d+$/.test(h) ||
    /^10\.\d+\.\d+\.\d+$/.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h)
  );
}

export function isAllowedOrigin(origin: string, c: Context, catalogReadOnly: boolean): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  const allowedEnv = getAllowedOriginsEnv();
  if (allowedEnv.includes(parsed.origin)) return true;

  const reqHost = (c.req.header('x-forwarded-host')?.split(',')[0] || c.req.header('host') || '').trim().toLowerCase();
  if (reqHost && parsed.host.toLowerCase() === reqHost) {
    return true;
  }

  // Allow local/LAN dev origins (e.g. Vite 5173 -> server 3456) only outside strict read-only production mode
  if (!catalogReadOnly && isPrivateOrLoopbackHost(parsed.hostname)) {
    return true;
  }

  return false;
}

function isSecureRequest(c: Context): boolean {
  const fwdProto = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (fwdProto === 'https') return true;
  return c.req.url.startsWith('https://');
}

function getClientIp(c: Context): string {
  const socketIp =
    (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress
      ?.replace(/^::ffff:/, '')
      .trim() || '';

  if (process.env.TRUST_PROXY === 'true' && (!socketIp || isPrivateOrLoopbackHost(socketIp))) {
    const real = c.req.header('x-real-ip')?.trim();
    if (real) return real;
    const fwdParts = (c.req.header('x-forwarded-for') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (fwdParts.length > 0) return fwdParts[fwdParts.length - 1];
  }
  return socketIp || 'local';
}

function setSessionCookie(c: Context, rawToken: string): void {
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 60 * 60 * 24 * SESSION_TTL_DAYS,
    secure: isSecureRequest(c),
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    secure: isSecureRequest(c),
  });
}

export function createCsrfMiddleware(configManager: ConfigManager): MiddlewareHandler {
  return async (c, next) => {
    const method = c.req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      await next();
      return;
    }

    const origin = c.req.header('origin');
    if (origin) {
      if (!isAllowedOrigin(origin, c, configManager.readOnly)) {
        return c.json({ error: '非法跨站请求来源' }, 403);
      }
      await next();
      return;
    }

    const referer = c.req.header('referer');
    if (referer) {
      try {
        const refOrigin = new URL(referer).origin;
        if (!isAllowedOrigin(refOrigin, c, configManager.readOnly)) {
          return c.json({ error: '非法跨站请求来源' }, 403);
        }
      } catch {
        return c.json({ error: '非法跨站请求来源' }, 403);
      }
    }

    await next();
  };
}

/**
 * Resolves the optional authenticated user session from the HttpOnly cookie.
 * Never blocks public browsing GET routes.
 */
export function createAuthMiddleware(db: CineboxDb): MiddlewareHandler {
  return async (c, next) => {
    const rawToken = getCookie(c, SESSION_COOKIE_NAME);
    const resolved = resolveSession(db, rawToken);
    c.set('user' as never, (resolved?.user ?? null) as never);
    c.set('sessionId' as never, (resolved?.sessionId ?? null) as never);
    await next();
  };
}

function isPersonalRoute(reqPath: string): boolean {
  return (
    /^\/api\/media\/\d+\/state$/.test(reqPath) ||
    reqPath === '/api/lists' ||
    reqPath.startsWith('/api/lists/') ||
    reqPath === '/api/collections' ||
    reqPath.startsWith('/api/collections/') ||
    reqPath === '/api/profile' ||
    reqPath.startsWith('/api/profile/')
  );
}

function isCatalogOpRoute(method: string, reqPath: string): boolean {
  if (reqPath.startsWith('/api/admin/') || reqPath.startsWith('/api/tmdb/')) return true;
  if (reqPath === '/api/config' && method !== 'GET' && method !== 'HEAD') return true;
  if (/^\/api\/media\/\d+\/(refine|ratings|douban|refresh)$/.test(reqPath)) return true;
  if (/^\/api\/people\/\d+\/sync$/.test(reqPath)) return true;
  return false;
}

/**
 * Orthogonal permission matrix decoupling `catalogReadOnly` (READ_ONLY_MODE=true)
 * from authenticated `user.role` (guest / user / admin).
 */
export function createAccessControlMiddleware(configManager: ConfigManager): MiddlewareHandler {
  return async (c, next) => {
    const reqPath = c.req.path;
    const method = c.req.method.toUpperCase();
    const user = getCurrentUser(c);

    // 1. Public auth & health endpoints handle their own rules
    if (reqPath === '/api/health') {
      await next();
      return;
    }

    // 2. Station-owner account ops (/api/auth/admin/*): allowed even in READ_ONLY_MODE (writes only user_data.db)
    if (reqPath.startsWith('/api/auth/admin/')) {
      if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);
      if (user.role !== 'admin') return c.json({ error: '仅站长可执行此操作' }, 403);
      await next();
      return;
    }

    if (reqPath.startsWith('/api/auth/')) {
      await next();
      return;
    }

    // 3. Personal user-data routes: require login; allowed even in READ_ONLY_MODE
    if (isPersonalRoute(reqPath)) {
      if (!user) {
        return c.json({ error: '请先登录以管理个人片单', authRequired: true }, 401);
      }
      await next();
      return;
    }

    // 4. Public catalog operations: strictly forbidden under READ_ONLY_MODE, else require admin
    if (isCatalogOpRoute(method, reqPath)) {
      if (configManager.readOnly) {
        return c.json({ error: '当前为公网只读展示模式，已禁用片库运维与联网拉取接口', readOnly: true }, 403);
      }
      if (!user) return c.json({ error: '请先登录站长账号', authRequired: true }, 401);
      if (user.role !== 'admin') return c.json({ error: '仅站长可执行片库运维操作' }, 403);
      await next();
      return;
    }

    // 5. Fallback guard: reject any other unexpected non-GET/HEAD mutation in READ_ONLY_MODE
    if (configManager.readOnly && method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      return c.json({ error: '当前为只读展示模式，已禁用此写入操作', readOnly: true }, 403);
    }

    await next();
  };
}

const usernameSchema = z
  .string()
  .trim()
  .min(3, '账号至少 3 个字符')
  .max(32, '账号最多 32 个字符')
  .regex(/^[a-zA-Z0-9_.-]+$/, '账号仅支持字母、数字、下划线、点或连字符');

const passwordSchema = z.string().min(8, '密码至少 8 位').max(128, '密码最多 128 位');

const setupSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(40).optional(),
  setupToken: z.string().optional(),
});

const registerSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(40).optional(),
  inviteCode: z.string().trim().max(40).optional(),
});

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
});

const createInviteSchema = z.object({
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

const adminSettingsSchema = z.object({
  registrationMode: z.enum(['invite_only', 'closed', 'open']),
});

export function createAuthRoutes(db: CineboxDb, configManager: ConfigManager): Hono {
  const app = new Hono();
  const limiter = new AuthRateLimiter();

  app.get('/auth/me', (c) => {
    const user = getCurrentUser(c);
    const needsSetup = getUserCount(db) === 0;
    const canSetup = needsSetup && (!configManager.readOnly || Boolean(process.env.ADMIN_SETUP_TOKEN));
    const payload: AuthMeResponse = {
      user,
      authenticated: Boolean(user),
      catalogReadOnly: configManager.readOnly,
      readOnly: configManager.readOnly,
      registrationMode: getRegistrationMode(db),
      needsSetup,
      canSetup,
    };
    return c.json(payload);
  });

  app.post('/auth/setup', async (c) => {
    const parsed = setupSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message || '初始化参数无效' }, 400);
    }

    const setupTokenEnv = (process.env.ADMIN_SETUP_TOKEN ?? '').trim();
    if (configManager.readOnly) {
      const provided = (parsed.data.setupToken || c.req.header('x-setup-token') || '').trim();
      if (!setupTokenEnv || !provided || !safeTokenEquals(provided, setupTokenEnv)) {
        return c.json({ error: '公网只读模式下禁止无令牌初始化站长账号' }, 403);
      }
    }

    try {
      const { user, migration } = await createAdminUserWithMigration(db, {
        username: parsed.data.username,
        password: parsed.data.password,
        displayName: parsed.data.displayName,
      });
      const sess = createSession(db, user.id, {
        userAgent: c.req.header('user-agent'),
        ip: getClientIp(c),
      });
      setSessionCookie(c, sess.rawToken);
      return c.json({ ok: true, user, migration }, 201);
    } catch (err) {
      if (err instanceof Error && err.message === 'ALREADY_INITIALIZED') {
        return c.json({ error: '站长账号已完成初始化' }, 409);
      }
      return c.json({ error: err instanceof Error ? err.message : '初始化失败' }, 500);
    }
  });

  app.post('/auth/register', async (c) => {
    const parsed = registerSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message || '注册参数无效' }, 400);
    }

    const ip = getClientIp(c);
    const uKey = parsed.data.username.toLowerCase();
    if (!limiter.checkAndHit(`reg:ip:${ip}`, 10, 3_600_000)) {
      return c.json({ error: '注册请求过于频繁，请稍后再试' }, 429);
    }
    if (!limiter.checkAndHit(`reg:user:${uKey}`, 5, 3_600_000)) {
      return c.json({ error: '该账号尝试过于频繁，请稍后再试' }, 429);
    }

    const mode = getRegistrationMode(db);
    if (mode === 'closed') {
      return c.json({ error: '当前已关闭新用户注册' }, 403);
    }
    if (getUserCount(db) === 0) {
      return c.json({ error: '系统尚未初始化站长账号，请先完成站长初始化' }, 409);
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const displayName = (parsed.data.displayName?.trim() || parsed.data.username).slice(0, 40);
    const code = (parsed.data.inviteCode ?? '').trim().toUpperCase();

    try {
      const userId = withTransaction(db, () => {
        const dup = db
          .prepare(`SELECT id FROM userdata.users WHERE username = ?`)
          .get(parsed.data.username) as { id: number } | undefined;
        if (dup) throw new Error('USERNAME_TAKEN');

        let validInviteCode: string | null = null;
        if (mode === 'invite_only') {
          if (!code) throw new Error('INVITE_REQUIRED');
          const inv = db
            .prepare(`SELECT code, used_by, expires_at FROM userdata.invite_codes WHERE code = ?`)
            .get(code) as { code: string; used_by: number | null; expires_at: string | null } | undefined;
          if (!inv) throw new Error('INVITE_INVALID');
          if (inv.used_by !== null) throw new Error('INVITE_USED');
          if (inv.expires_at) {
            const expMs = Date.parse(inv.expires_at.includes('T') ? inv.expires_at : `${inv.expires_at.replace(' ', 'T')}Z`);
            if (Number.isFinite(expMs) && expMs <= Date.now()) throw new Error('INVITE_EXPIRED');
          }
          validInviteCode = inv.code;
        }

        const res = db
          .prepare(
            `INSERT INTO userdata.users (username, password_hash, role, display_name, created_at, updated_at)
             VALUES (?, ?, 'user', ?, datetime('now'), datetime('now'))`
          )
          .run(parsed.data.username, passwordHash, displayName);
        const newId = Number(res.lastInsertRowid);

        if (validInviteCode) {
          const upd = db
            .prepare(`UPDATE userdata.invite_codes SET used_by = ? WHERE code = ? AND used_by IS NULL`)
            .run(newId, validInviteCode);
          if (Number(upd.changes ?? 0) !== 1) throw new Error('INVITE_USED');
        }
        return newId;
      });

      const row = db.prepare(`SELECT * FROM userdata.users WHERE id = ?`).get(userId) as unknown as RawUserRow;
      const user = toPublicUser(row);
      const sess = createSession(db, user.id, {
        userAgent: c.req.header('user-agent'),
        ip,
      });
      setSessionCookie(c, sess.rawToken);
      return c.json({ ok: true, user }, 201);
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'USERNAME_TAKEN') return c.json({ error: '该账号已被使用' }, 409);
        if (err.message === 'INVITE_REQUIRED') return c.json({ error: '当前仅限受邀注册，请输入邀请码' }, 400);
        if (err.message === 'INVITE_INVALID') return c.json({ error: '邀请码无效' }, 400);
        if (err.message === 'INVITE_USED') return c.json({ error: '该邀请码已被使用' }, 409);
        if (err.message === 'INVITE_EXPIRED') return c.json({ error: '该邀请码已过期' }, 400);
      }
      return c.json({ error: err instanceof Error ? err.message : '注册失败' }, 500);
    }
  });

  app.post('/auth/login', async (c) => {
    const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: '请输入账号和密码' }, 400);
    }

    const ip = getClientIp(c);
    const uKey = parsed.data.username.toLowerCase();
    if (!limiter.checkAndHit(`login:ip:${ip}`, 30, 15 * 60_000)) {
      return c.json({ error: '登录尝试过于频繁，请 15 分钟后再试' }, 429);
    }
    if (!limiter.checkAndHit(`login:user:${uKey}`, 10, 15 * 60_000)) {
      return c.json({ error: '该账号登录失败次数过多，请稍后再试' }, 429);
    }

    const row = db
      .prepare(`SELECT * FROM userdata.users WHERE username = ?`)
      .get(parsed.data.username) as unknown as RawUserRow | undefined;

    const valid = await verifyPassword(parsed.data.password, row?.password_hash ?? null);
    if (!row || !valid) {
      return c.json({ error: '账号或密码错误' }, 401);
    }

    limiter.clear(`login:user:${uKey}`);
    const user = toPublicUser(row);
    const sess = createSession(db, user.id, {
      userAgent: c.req.header('user-agent'),
      ip,
    });
    setSessionCookie(c, sess.rawToken);
    return c.json({ ok: true, user });
  });

  app.post('/auth/logout', (c) => {
    const rawToken = getCookie(c, SESSION_COOKIE_NAME);
    deleteSessionByToken(db, rawToken);
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  // --- Station-owner account ops (/api/auth/admin/*) ---
  app.get('/auth/admin/invites', (c) => {
    const rows = db
      .prepare(
        `SELECT ic.code, ic.created_by, cu.username AS created_by_username,
                ic.used_by, uu.username AS used_by_username,
                ic.expires_at, ic.created_at
         FROM userdata.invite_codes ic
         LEFT JOIN userdata.users cu ON cu.id = ic.created_by
         LEFT JOIN userdata.users uu ON uu.id = ic.used_by
         ORDER BY ic.created_at DESC`
      )
      .all() as any[];

    const items: InviteCodeEntry[] = rows.map((r) => ({
      code: r.code,
      createdBy: Number(r.created_by),
      createdByUsername: r.created_by_username ?? null,
      usedBy: r.used_by == null ? null : Number(r.used_by),
      usedByUsername: r.used_by_username ?? null,
      expiresAt: r.expires_at ?? null,
      createdAt: r.created_at,
    }));

    return c.json({
      registrationMode: getRegistrationMode(db),
      items,
    });
  });

  app.post('/auth/admin/invites', async (c) => {
    const user = getCurrentUser(c)!;
    const parsed = createInviteSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: '邀请码参数无效' }, 400);

    const expiresAt = parsed.data.expiresInDays
      ? new Date(Date.now() + parsed.data.expiresInDays * 86_400_000)
          .toISOString()
          .replace('T', ' ')
          .slice(0, 19)
      : null;

    let code = generateInviteCode();
    for (let i = 0; i < 5; i++) {
      const exists = db.prepare(`SELECT code FROM userdata.invite_codes WHERE code = ?`).get(code);
      if (!exists) break;
      code = generateInviteCode();
    }

    db.prepare(
      `INSERT INTO userdata.invite_codes (code, created_by, expires_at, created_at)
       VALUES (?, ?, ?, datetime('now'))`
    ).run(code, user.id, expiresAt);

    const entry: InviteCodeEntry = {
      code,
      createdBy: user.id,
      createdByUsername: user.username,
      usedBy: null,
      usedByUsername: null,
      expiresAt,
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
    };
    return c.json({ ok: true, invite: entry }, 201);
  });

  app.delete('/auth/admin/invites/:code', (c) => {
    const code = c.req.param('code').trim().toUpperCase();
    const res = db.prepare(`DELETE FROM userdata.invite_codes WHERE code = ?`).run(code);
    if (Number(res.changes ?? 0) === 0) return c.json({ error: '邀请码不存在' }, 404);
    return c.json({ ok: true });
  });

  app.get('/auth/admin/users', (c) => {
    const rows = db
      .prepare(
        `SELECT u.id, u.username, u.role, u.display_name, u.created_at,
                (SELECT COUNT(*) FROM userdata.user_states us WHERE us.user_id = u.id AND us.status = 'watched') AS watched_count,
                (SELECT COUNT(*) FROM userdata.user_states us WHERE us.user_id = u.id AND us.status = 'watchlist') AS watchlist_count,
                (SELECT COUNT(*) FROM userdata.collections col WHERE col.user_id = u.id) AS collections_count
         FROM userdata.users u
         ORDER BY u.id ASC`
      )
      .all() as any[];

    const items: AdminUserSummary[] = rows.map((r) => ({
      id: Number(r.id),
      username: r.username,
      role: r.role,
      displayName: r.display_name,
      createdAt: r.created_at,
      watchedCount: Number(r.watched_count || 0),
      watchlistCount: Number(r.watchlist_count || 0),
      collectionsCount: Number(r.collections_count || 0),
    }));
    return c.json({ items });
  });

  app.patch('/auth/admin/settings', async (c) => {
    const parsed = adminSettingsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: '注册策略无效' }, 400);
    setRegistrationMode(db, parsed.data.registrationMode as RegistrationMode);
    return c.json({ ok: true, registrationMode: parsed.data.registrationMode });
  });

  return app;
}
