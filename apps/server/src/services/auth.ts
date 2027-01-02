import crypto from 'node:crypto';
import type { AuthUser, CopyFormat, MediaType, RegistrationMode, UserRole } from '@cinebox/shared';
import { withTransaction, type CineboxDb } from '../db/index.js';

export const SESSION_COOKIE_NAME = 'cinebox_session';
export const SESSION_TTL_DAYS = 30;
const SESSION_RENEW_THRESHOLD_MS = 60 * 60 * 1000; // 1 hour low-frequency sliding renewal
const SCRYPT_KEYLEN = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

export interface RawUserRow {
  id: number;
  username: string;
  password_hash: string;
  role: UserRole;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  banner_tmdb_id: number | null;
  banner_media_type: MediaType | null;
  favorite_media_json: string;
  default_copy_format: CopyFormat;
  created_at: string;
  updated_at: string;
}

export function parseFavoriteMediaJson(raw: string | null | undefined): { tmdbId: number; mediaType: MediaType }[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const out: { tmdbId: number; mediaType: MediaType }[] = [];
    for (const item of arr) {
      if (
        item &&
        Number.isInteger(item.tmdbId) &&
        item.tmdbId > 0 &&
        (item.mediaType === 'movie' || item.mediaType === 'tv')
      ) {
        out.push({ tmdbId: item.tmdbId, mediaType: item.mediaType });
      }
      if (out.length >= 4) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function toPublicUser(row: RawUserRow): AuthUser {
  return {
    id: Number(row.id),
    username: row.username,
    role: row.role,
    displayName: row.display_name,
    bio: row.bio ?? null,
    avatarUrl: row.avatar_url ?? null,
    bannerTmdbId: row.banner_tmdb_id ?? null,
    bannerMediaType: row.banner_media_type ?? null,
    favoriteMedia: parseFavoriteMediaJson(row.favorite_media_json),
    defaultCopyFormat: row.default_copy_format,
    createdAt: row.created_at,
  };
}

function scryptAsync(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scryptAsync(password, salt);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

const DUMMY_SALT = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');
const DUMMY_HASH = crypto.scryptSync('__cinebox_dummy_password__', DUMMY_SALT, SCRYPT_KEYLEN, SCRYPT_PARAMS);

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) {
    // Equalize timing when user does not exist
    const derived = await scryptAsync(password, DUMMY_SALT);
    crypto.timingSafeEqual(derived, DUMMY_HASH);
    return false;
  }
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  if (salt.length < 8 || expected.length !== SCRYPT_KEYLEN) return false;
  const derived = await scryptAsync(password, salt);
  return crypto.timingSafeEqual(derived, expected);
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function parseDeviceLabel(ua: string | undefined): string {
  if (!ua) return '未知设备';
  const s = ua;
  let browser = '浏览器';
  if (/Edg\//i.test(s)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(s)) browser = 'Opera';
  else if (/Chrome\/|CriOS\//i.test(s) && !/Chromium/i.test(s)) browser = 'Chrome';
  else if (/Firefox\/|FxiOS\//i.test(s)) browser = 'Firefox';
  else if (/Safari\//i.test(s) && !/Chrome|Chromium|CriOS/i.test(s)) browser = 'Safari';
  else if (/curl/i.test(s)) browser = 'curl';

  let os = '';
  if (/iPhone|iPod/i.test(s)) os = 'iOS';
  else if (/iPad/i.test(s)) os = 'iPadOS';
  else if (/Android/i.test(s)) os = 'Android';
  else if (/Macintosh|Mac OS X/i.test(s)) os = 'macOS';
  else if (/Windows/i.test(s)) os = 'Windows';
  else if (/Linux/i.test(s)) os = 'Linux';

  return os ? `${browser} · ${os}` : browser;
}

export function maskIpHint(ip: string | undefined): string | null {
  if (!ip) return null;
  const cleaned = ip.trim();
  if (!cleaned) return null;
  if (cleaned === '::1' || cleaned === '127.0.0.1') return '本机';
  if (cleaned.includes('.')) {
    const parts = cleaned.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.*.*`;
  }
  if (cleaned.includes(':')) {
    const parts = cleaned.split(':').filter(Boolean);
    return `${parts.slice(0, 2).join(':')}:*`;
  }
  return null;
}

function parseSqliteUtcMs(ts: string): number {
  if (!ts) return 0;
  const normalized = ts.includes('T') ? (ts.endsWith('Z') ? ts : `${ts}Z`) : `${ts.replace(' ', 'T')}Z`;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : 0;
}

export function getUserCount(db: CineboxDb): number {
  const row = db.prepare(`SELECT COUNT(*) AS cnt FROM userdata.users`).get() as { cnt: number };
  return Number(row?.cnt ?? 0);
}

export function getRegistrationMode(db: CineboxDb): RegistrationMode {
  const row = db
    .prepare(`SELECT value FROM userdata.auth_settings WHERE key = 'registration_mode'`)
    .get() as { value: string } | undefined;
  const val = row?.value;
  if (val === 'open' || val === 'closed' || val === 'invite_only') return val;
  return 'invite_only';
}

export function setRegistrationMode(db: CineboxDb, mode: RegistrationMode): void {
  db.prepare(
    `INSERT INTO userdata.auth_settings (key, value, updated_at)
     VALUES ('registration_mode', ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  ).run(mode);
}

export function pruneExpiredSessions(db: CineboxDb): void {
  try {
    db.prepare(`DELETE FROM userdata.user_sessions WHERE expires_at <= datetime('now')`).run();
  } catch {
    // ignore best-effort cleanup failure
  }
}

export function createSession(
  db: CineboxDb,
  userId: number,
  meta: { userAgent?: string; ip?: string }
): { rawToken: string; sessionId: number; expiresAt: string } {
  pruneExpiredSessions(db);
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);
  const deviceLabel = parseDeviceLabel(meta.userAgent);
  const ipHint = maskIpHint(meta.ip);

  const res = db
    .prepare(
      `INSERT INTO userdata.user_sessions (token_hash, user_id, device_label, ip_hint, expires_at, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
    )
    .run(tokenHash, userId, deviceLabel, ipHint, expiresAt);

  return { rawToken, sessionId: Number(res.lastInsertRowid), expiresAt };
}

export function resolveSession(
  db: CineboxDb,
  rawToken: string | undefined
): { user: AuthUser; sessionId: number } | null {
  if (!rawToken || rawToken.length < 16 || rawToken.length > 256) return null;
  const tokenHash = hashSessionToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at, s.last_seen_at, u.*
       FROM userdata.user_sessions s
       JOIN userdata.users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (RawUserRow & { session_id: number; expires_at: string; last_seen_at: string }) | undefined;

  if (!row) return null;
  const nowMs = Date.now();
  const expiresMs = parseSqliteUtcMs(row.expires_at);
  if (expiresMs <= nowMs) {
    db.prepare(`DELETE FROM userdata.user_sessions WHERE id = ?`).run(row.session_id);
    return null;
  }

  // Low-frequency sliding renewal: only write when > 1h elapsed since last_seen_at
  const lastSeenMs = parseSqliteUtcMs(row.last_seen_at);
  if (nowMs - lastSeenMs > SESSION_RENEW_THRESHOLD_MS) {
    const nextExpires = new Date(nowMs + SESSION_TTL_DAYS * 86_400_000)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19);
    db.prepare(
      `UPDATE userdata.user_sessions
       SET last_seen_at = datetime('now'), expires_at = ?
       WHERE id = ?`
    ).run(nextExpires, row.session_id);
  }

  return {
    user: toPublicUser(row),
    sessionId: Number(row.session_id),
  };
}

export function deleteSessionByToken(db: CineboxDb, rawToken: string | undefined): void {
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  db.prepare(`DELETE FROM userdata.user_sessions WHERE token_hash = ?`).run(tokenHash);
}

export function generateInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += alphabet[bytes[i] % alphabet.length];
    part2 += alphabet[bytes[i + 4] % alphabet.length];
  }
  return `CBX-${part1}-${part2}`;
}

export function migrateLegacyUserDataToAdmin(
  db: CineboxDb,
  adminUserId: number
): { statesMigrated: number; collectionsMigrated: number; itemsMigrated: number; skippedAlreadyMigrated: boolean } {
  return withTransaction(db, () => {
    const marker = db
      .prepare(`SELECT value FROM userdata.auth_settings WHERE key = 'legacy_migrated_at'`)
      .get() as { value: string } | undefined;
    if (marker) {
      return {
        statesMigrated: 0,
        collectionsMigrated: 0,
        itemsMigrated: 0,
        skippedAlreadyMigrated: true,
      };
    }

    const legacyStatesTable = db
      .prepare(`SELECT name FROM main.sqlite_master WHERE type = 'table' AND name = 'user_states'`)
      .get() as { name: string } | undefined;

    let statesMigrated = 0;
    let collectionsMigrated = 0;
    let itemsMigrated = 0;

    if (legacyStatesTable) {
      const legacyStates = db
        .prepare(
          `SELECT m.tmdb_id, m.media_type, u.status, u.personal_rating, u.note, u.updated_at
           FROM main.user_states u
           JOIN main.media_items m ON m.id = u.media_id`
        )
        .all() as {
        tmdb_id: number;
        media_type: MediaType;
        status: 'watching' | 'watchlist' | 'watched' | 'skipped';
        personal_rating: number | null;
        note: string | null;
        updated_at: string | null;
      }[];

      const insState = db.prepare(
        `INSERT OR IGNORE INTO userdata.user_states
           (user_id, tmdb_id, media_type, status, personal_rating, note, watched_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`
      );
      for (const s of legacyStates) {
        const rating =
          typeof s.personal_rating === 'number' && Number.isFinite(s.personal_rating)
            ? Math.round(s.personal_rating) >= 1 && Math.round(s.personal_rating) <= 10
              ? Math.round(s.personal_rating)
              : null
            : null;
        const watchedAt =
          s.status === 'watched' && s.updated_at && /^\d{4}-\d{2}-\d{2}/.test(s.updated_at)
            ? s.updated_at.slice(0, 10)
            : null;
        const res = insState.run(
          adminUserId,
          s.tmdb_id,
          s.media_type,
          s.status,
          rating,
          s.note ?? null,
          watchedAt,
          s.updated_at ?? null
        );
        if (Number(res.changes ?? 0) > 0) statesMigrated++;
      }
    }

    const legacyColsTable = db
      .prepare(`SELECT name FROM main.sqlite_master WHERE type = 'table' AND name = 'collections'`)
      .get() as { name: string } | undefined;

    if (legacyColsTable) {
      const legacyCols = db
        .prepare(`SELECT id, name, description, created_at, updated_at FROM main.collections ORDER BY id ASC`)
        .all() as { id: number; name: string; description: string | null; created_at: string; updated_at: string }[];

      const insCol = db.prepare(
        `INSERT INTO userdata.collections (user_id, name, description, is_pinned, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, 0, 0, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))`
      );
      const getLegacyItems = db.prepare(
        `SELECT m.tmdb_id, m.media_type, ci.added_at
         FROM main.collection_items ci
         JOIN main.media_items m ON m.id = ci.media_id
         WHERE ci.collection_id = ?
         ORDER BY ci.added_at ASC`
      );
      const insItem = db.prepare(
        `INSERT OR IGNORE INTO userdata.collection_items (collection_id, tmdb_id, media_type, sort_order, added_at)
         VALUES (?, ?, ?, ?, COALESCE(?, datetime('now')))`
      );

      for (const col of legacyCols) {
        const colRes = insCol.run(adminUserId, col.name, col.description ?? null, col.created_at, col.updated_at);
        const newColId = Number(colRes.lastInsertRowid);
        collectionsMigrated++;
        const items = getLegacyItems.all(col.id) as {
          tmdb_id: number;
          media_type: MediaType;
          added_at: string | null;
        }[];
        items.forEach((item, idx) => {
          const itemRes = insItem.run(newColId, item.tmdb_id, item.media_type, idx, item.added_at);
          if (Number(itemRes.changes ?? 0) > 0) itemsMigrated++;
        });
      }
    }

    db.prepare(
      `INSERT INTO userdata.auth_settings (key, value, updated_at)
       VALUES ('legacy_migrated_at', datetime('now'), datetime('now'))`
    ).run();

    return { statesMigrated, collectionsMigrated, itemsMigrated, skippedAlreadyMigrated: false };
  });
}

export async function createAdminUserWithMigration(
  db: CineboxDb,
  input: { username: string; password: string; displayName?: string }
): Promise<{ user: AuthUser; migration: ReturnType<typeof migrateLegacyUserDataToAdmin> }> {
  const passwordHash = await hashPassword(input.password);
  const displayName = (input.displayName?.trim() || input.username).slice(0, 40);

  const userId = withTransaction(db, () => {
    if (getUserCount(db) > 0) {
      throw new Error('ALREADY_INITIALIZED');
    }
    const res = db
      .prepare(
        `INSERT INTO userdata.users (username, password_hash, role, display_name, created_at, updated_at)
         VALUES (?, ?, 'admin', ?, datetime('now'), datetime('now'))`
      )
      .run(input.username.trim(), passwordHash, displayName);
    return Number(res.lastInsertRowid);
  });

  const migration = migrateLegacyUserDataToAdmin(db, userId);
  const row = db.prepare(`SELECT * FROM userdata.users WHERE id = ?`).get(userId) as unknown as RawUserRow;
  return { user: toPublicUser(row), migration };
}

export async function ensureEnvAdminInitialized(db: CineboxDb): Promise<void> {
  if (getUserCount(db) > 0) return;
  const username = (process.env.ADMIN_INIT_USERNAME ?? '').trim();
  const password = process.env.ADMIN_INIT_PASSWORD ?? '';
  if (!username || password.length < 8) return;
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
    console.warn('[Cinebox Auth] ADMIN_INIT_USERNAME invalid format (expected 3-32 chars of a-z0-9_.-)');
    return;
  }
  try {
    const { user, migration } = await createAdminUserWithMigration(db, {
      username,
      password,
      displayName: (process.env.ADMIN_INIT_DISPLAY_NAME ?? username).trim(),
    });
    console.log(
      `[Cinebox Auth] Initialized admin "${user.username}" (migrated ${migration.statesMigrated} states, ${migration.collectionsMigrated} collections)`
    );
  } catch (err) {
    if (err instanceof Error && err.message === 'ALREADY_INITIALIZED') return;
    console.warn('[Cinebox Auth] Env admin initialization failed:', err);
  }
}

export class AuthRateLimiter {
  private buckets = new Map<string, number[]>();
  private lastPrune = Date.now();

  private prune(now: number, maxWindowMs: number): void {
    if (now - this.lastPrune < 60_000) return;
    this.lastPrune = now;
    for (const [key, stamps] of this.buckets.entries()) {
      const alive = stamps.filter((t) => now - t < maxWindowMs);
      if (alive.length === 0) this.buckets.delete(key);
      else this.buckets.set(key, alive);
    }
  }

  checkAndHit(key: string, maxHits: number, windowMs: number): boolean {
    const now = Date.now();
    this.prune(now, 3_600_000);
    const list = (this.buckets.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= maxHits) {
      this.buckets.set(key, list);
      return false;
    }
    list.push(now);
    this.buckets.set(key, list);
    return true;
  }

  clear(key: string): void {
    this.buckets.delete(key);
  }
}
