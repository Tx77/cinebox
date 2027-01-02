import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCineboxApp } from '../src/app.js';
import { clearDemoLibrary } from '../src/services/demo-seed.js';
import { authHeaders, createInviteAndRegisterUser, setupAdminSession } from './helpers.js';

describe('Phase 1 Multi-Account, Split DB, Migration & Orthogonal Permissions', () => {
  const dirs: string[] = [];
  const apps: ReturnType<typeof createCineboxApp>[] = [];

  function makeApp(opts: { dataDir?: string; readOnly?: boolean } = {}) {
    const dir = opts.dataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-auth-test-'));
    if (!opts.dataDir) dirs.push(dir);
    const ctx = createCineboxApp({ dataDir: dir, readOnly: opts.readOnly });
    apps.push(ctx);
    return { ctx, dir };
  }

  after(() => {
    for (const ctx of apps) {
      try {
        ctx.db.close();
      } catch {
        // closed
      }
    }
    for (const dir of dirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('migrates legacy main.user_states and main.collections to admin via (tmdb_id, media_type) and survives media_id rebuilds', async () => {
    const { ctx, dir } = makeApp();
    // Seed a legacy media item + legacy main.user_states + main.collections
    const mRes = ctx.db
      .prepare(
        `INSERT INTO media_items (tmdb_id, media_type, title_zh, title_original, release_year)
         VALUES (603, 'movie', '黑客帝国', 'The Matrix', 1999)`
      )
      .run();
    const oldMediaId = Number(mRes.lastInsertRowid);
    ctx.db
      .prepare(
        `INSERT INTO user_states (media_id, status, progress_text, personal_rating, note, updated_at)
         VALUES (?, 'watched', '旧进度文字应忽略', 10, '影史经典', '2026-10-12 18:00:00')`
      )
      .run(oldMediaId);
    const colRes = ctx.db
      .prepare(`INSERT INTO collections (name, description) VALUES ('老库片单', '迁移测试')`)
      .run();
    ctx.db
      .prepare(`INSERT INTO collection_items (collection_id, media_id) VALUES (?, ?)`)
      .run(Number(colRes.lastInsertRowid), oldMediaId);

    // First-run setup creates admin and triggers idempotent migration
    const { cookie, userId } = await setupAdminSession(ctx);

    // Second setup attempt must return 409
    const dupSetup = await ctx.app.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'attacker', password: 'Password123!' }),
    });
    assert.equal(dupSetup.status, 409);

    // Check migrated state & watched_at backfill (no progress_text column in userdata)
    const stateCols = ctx.db.prepare(`PRAGMA userdata.table_info(user_states)`).all() as { name: string }[];
    assert.equal(stateCols.some((c) => c.name === 'progress_text'), false);

    const migratedState = ctx.db
      .prepare(`SELECT status, personal_rating, note, watched_at FROM userdata.user_states WHERE user_id = ? AND tmdb_id = 603 AND media_type = 'movie'`)
      .get(userId) as { status: string; personal_rating: number; note: string; watched_at: string };
    assert.equal(migratedState.status, 'watched');
    assert.equal(migratedState.personal_rating, 10);
    assert.equal(migratedState.note, '影史经典');
    assert.equal(migratedState.watched_at, '2026-10-12');

    // Legacy main.user_states remains untouched as rollback insurance
    const legacyStillThere = ctx.db.prepare(`SELECT COUNT(*) AS c FROM main.user_states`).get() as { c: number };
    assert.equal(legacyStillThere.c, 1);

    // Rebuild media_items with a brand-new auto-increment id to prove business-key resilience
    ctx.db.prepare(`DELETE FROM main.media_items WHERE id = ?`).run(oldMediaId);
    ctx.db.prepare(`INSERT INTO main.media_items (id, tmdb_id, media_type, title_zh, title_original, release_year) VALUES (9999, 603, 'movie', '黑客帝国', 'The Matrix', 1999)`).run();

    const listsRes = await ctx.app.request('/api/lists', { headers: authHeaders(cookie) });
    assert.equal(listsRes.status, 200);
    const lists = (await listsRes.json()) as any;
    assert.equal(lists.counts.watched, 1);
    assert.equal(lists.watched[0].id, 9999);
    assert.equal(lists.collections.length, 1);
    assert.equal(lists.collections[0].name, '老库片单');
    assert.equal(lists.collections[0].items[0].id, 9999);

    // Ensure physical user_data.db exists alongside cinebox.db
    assert.equal(fs.existsSync(path.join(dir, 'user_data.db')), true);
  });

  it('enforces multi-user isolation, invite codes, registration_mode, watched_at lifecycle, and role boundaries', async () => {
    const { ctx } = makeApp();
    ctx.db
      .prepare(
        `INSERT INTO media_items (tmdb_id, media_type, title_zh, title_original, release_year)
         VALUES (157336, 'movie', '星际穿越', 'Interstellar', 2014)`
      )
      .run();
    const media = ctx.db.prepare(`SELECT id FROM media_items WHERE tmdb_id = 157336`).get() as { id: number };

    // Default registrationMode is invite_only
    const meGuest = (await (await ctx.app.request('/api/auth/me')).json()) as any;
    assert.equal(meGuest.registrationMode, 'invite_only');
    assert.equal(meGuest.authenticated, false);
    assert.equal(meGuest.needsSetup, true);

    const { cookie: adminCookie } = await setupAdminSession(ctx);

    // Register without invite fails in invite_only
    const noInv = await ctx.app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'Password#123' }),
    });
    assert.equal(noInv.status, 400);

    // Create two users via invite codes
    const alice = await createInviteAndRegisterUser(ctx, adminCookie, { username: 'alice' });
    const bob = await createInviteAndRegisterUser(ctx, adminCookie, { username: 'bob' });

    // Alice marks Interstellar watched (watched_at auto-set), edits note (watched_at preserved), then switches to watchlist (cleared)
    const w1 = await (
      await ctx.app.request(`/api/media/${media.id}/state`, {
        method: 'POST',
        headers: authHeaders(alice.cookie, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: 'watched', personalRating: 9, note: '初看' }),
      })
    ).json() as any;
    assert.match(w1.userState.watchedAt, /^\d{4}-\d{2}-\d{2}$/);
    const origDate = w1.userState.watchedAt;

    // Backdate watched_at in DB, then update note only -> must NOT overwrite watched_at
    ctx.db
      .prepare(`UPDATE userdata.user_states SET watched_at = '2025-05-01' WHERE user_id = ? AND tmdb_id = 157336`)
      .run(alice.userId);
    const w2 = await (
      await ctx.app.request(`/api/media/${media.id}/state`, {
        method: 'POST',
        headers: authHeaders(alice.cookie, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: 'watched', note: '重看修订' }),
      })
    ).json() as any;
    assert.equal(w2.userState.watchedAt, '2025-05-01');
    assert.equal(w2.userState.personalRating, 9);
    assert.ok(origDate);

    // Bob does NOT see Alice's state or collection
    const aliceCol = (await (
      await ctx.app.request('/api/collections', {
        method: 'POST',
        headers: authHeaders(alice.cookie, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name: 'Alice 私藏' }),
      })
    ).json()) as { id: number };
    const bobLists = (await (await ctx.app.request('/api/lists', { headers: authHeaders(bob.cookie) })).json()) as any;
    assert.equal(bobLists.counts.watched, 0);
    assert.equal(bobLists.counts.collections, 0);
    const bobDel = await ctx.app.request(`/api/collections/${aliceCol.id}`, {
      method: 'DELETE',
      headers: authHeaders(bob.cookie),
    });
    assert.equal(bobDel.status, 404);

    // Leaving watched clears watched_at
    const w3 = await (
      await ctx.app.request(`/api/media/${media.id}/state`, {
        method: 'POST',
        headers: authHeaders(alice.cookie, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: 'watchlist' }),
      })
    ).json() as any;
    assert.equal(w3.userState.watchedAt, null);

    // Regular user gets 403 on catalog admin ops and auth admin ops
    assert.equal((await ctx.app.request('/api/admin/status', { headers: authHeaders(alice.cookie) })).status, 403);
    assert.equal((await ctx.app.request('/api/auth/admin/invites', { headers: authHeaders(alice.cookie) })).status, 403);
    assert.equal((await ctx.app.request('/api/config', {
      method: 'PATCH',
      headers: authHeaders(alice.cookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ defaultCopyFormat: 'zh' }),
    })).status, 403);

    // Secrets redacted for non-admin
    ctx.configManager.update({ tmdbApiKey: 'super-secret-tmdb-key', proxyUrl: 'http://127.0.0.1:7890' });
    const guestCfg = (await (await ctx.app.request('/api/config')).json()) as any;
    assert.equal(guestCfg.hasTmdbApiKey, false);
    assert.equal(guestCfg.proxyUrl, '');
    const userCfg = (await (await ctx.app.request('/api/config', { headers: authHeaders(alice.cookie) })).json()) as any;
    assert.equal(userCfg.hasTmdbApiKey, false);
    const adminCfg = (await (await ctx.app.request('/api/config', { headers: authHeaders(adminCookie) })).json()) as any;
    assert.equal(adminCfg.hasTmdbApiKey, true);

    // Switch registration_mode to closed
    const modeRes = await ctx.app.request('/api/auth/admin/settings', {
      method: 'PATCH',
      headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ registrationMode: 'closed' }),
    });
    assert.equal(modeRes.status, 200);
    const closedReg = await ctx.app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'charlie', password: 'Password#123' }),
    });
    assert.equal(closedReg.status, 403);
  });

  it('decouples READ_ONLY_MODE: users write lists, admin manages invites, catalog ops stay 403, snowball not enqueued', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-ro-split-'));
    dirs.push(dir);
    const writer = createCineboxApp({ dataDir: dir });
    writer.configManager.update({ tmdbApiKey: 'dummy-key-no-snowball' });
    writer.db
      .prepare(
        `INSERT INTO media_items (tmdb_id, media_type, title_zh, title_original, release_year)
         VALUES (438631, 'movie', '沙丘', 'Dune', 2021)`
      )
      .run();
    const { cookie: wAdminCookie } = await setupAdminSession(writer);
    await createInviteAndRegisterUser(writer, wAdminCookie, { username: 'viewer' });
    writer.db.close();

    const ro = createCineboxApp({ dataDir: dir, readOnly: true });
    apps.push(ro);
    const media = ro.db.prepare(`SELECT id FROM media_items WHERE tmdb_id = 438631`).get() as { id: number };

    // Public GET works
    assert.equal((await ro.app.request('/api/home')).status, 200);
    // Unauthenticated personal routes return 401
    assert.equal((await ro.app.request('/api/lists')).status, 401);

    // Login as viewer (role=user)
    const vLogin = await ro.app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'viewer', password: 'CineboxUser#2027' }),
    });
    assert.equal(vLogin.status, 200);
    const viewerCookie = (vLogin.headers.get('set-cookie') || '').split(';')[0];

    // Viewer CAN update personal state & collections in READ_ONLY_MODE
    const stRes = await ro.app.request(`/api/media/${media.id}/state`, {
      method: 'POST',
      headers: authHeaders(viewerCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status: 'watchlist', personalRating: 9, note: '只读模式可写个人片单' }),
    });
    assert.equal(stRes.status, 200);

    // Snowball job MUST NOT be enqueued in READ_ONLY_MODE
    const jobsCnt = (ro.db.prepare(`SELECT COUNT(*) AS c FROM jobs WHERE job_type = 'snowball_recommend'`).get() as { c: number }).c;
    assert.equal(jobsCnt, 0);

    // Login as admin in READ_ONLY_MODE
    const aLogin = await ro.app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'CineboxAdmin#2027' }),
    });
    const adminCookie = (aLogin.headers.get('set-cookie') || '').split(';')[0];

    // Admin CAN manage invites in READ_ONLY_MODE
    const invRes = await ro.app.request('/api/auth/admin/invites', {
      method: 'POST',
      headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ expiresInDays: 7 }),
    });
    assert.equal(invRes.status, 201);

    // Admin CANNOT touch catalog ops in READ_ONLY_MODE (strictly 403)
    for (const [method, p] of [
      ['GET', '/api/admin/status'],
      ['GET', '/api/tmdb/search?q=dune'],
      ['POST', '/api/tmdb/import'],
      ['PATCH', '/api/config'],
      ['PATCH', `/api/media/${media.id}/douban`],
      ['POST', `/api/media/${media.id}/refine`],
      ['POST', `/api/media/${media.id}/ratings`],
      ['POST', `/api/media/${media.id}/refresh`],
      ['POST', '/api/people/1/sync'],
    ] as const) {
      const res = await ro.app.request(p, {
        method,
        headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
        ...(method !== 'GET' ? { body: JSON.stringify({}) } : {}),
      });
      assert.equal(res.status, 403, `Expected 403 in READ_ONLY_MODE for ${method} ${p}`);
    }

    // Strict CORS/CSRF check in READ_ONLY_MODE
    const badCors = await ro.app.request('/api/health', {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(badCors.headers.get('access-control-allow-origin'), null);

    const badCsrf = await ro.app.request(`/api/media/${media.id}/state`, {
      method: 'POST',
      headers: authHeaders(viewerCookie, {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example.com',
      }),
      body: JSON.stringify({ status: 'watched' }),
    });
    assert.equal(badCsrf.status, 403);
  });

  it('throttles session sliding renewal to > 1h and enforces login rate limits', async () => {
    const { ctx } = makeApp();
    const { cookie } = await setupAdminSession(ctx);

    // Verify rapid GET does not rewrite last_seen_at
    ctx.db.prepare(`UPDATE userdata.user_sessions SET last_seen_at = datetime('now', '-5 minutes')`).run();
    const before = (ctx.db.prepare(`SELECT last_seen_at FROM userdata.user_sessions LIMIT 1`).get() as { last_seen_at: string }).last_seen_at;
    await ctx.app.request('/api/auth/me', { headers: authHeaders(cookie) });
    const afterRecent = (ctx.db.prepare(`SELECT last_seen_at FROM userdata.user_sessions LIMIT 1`).get() as { last_seen_at: string }).last_seen_at;
    assert.equal(afterRecent, before);

    // When > 1h stale, GET triggers sliding renewal
    ctx.db.prepare(`UPDATE userdata.user_sessions SET last_seen_at = datetime('now', '-2 hours')`).run();
    const staleBefore = (ctx.db.prepare(`SELECT last_seen_at FROM userdata.user_sessions LIMIT 1`).get() as { last_seen_at: string }).last_seen_at;
    await ctx.app.request('/api/auth/me', { headers: authHeaders(cookie) });
    const renewed = (ctx.db.prepare(`SELECT last_seen_at FROM userdata.user_sessions LIMIT 1`).get() as { last_seen_at: string }).last_seen_at;
    assert.notEqual(renewed, staleBefore);

    // Repeated failed logins hit username rate limit (10 attempts / 15m -> 11th returns 429)
    for (let i = 0; i < 10; i++) {
      const res = await ctx.app.request('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'wrong-password' }),
      });
      assert.equal(res.status, 401);
    }
    const limited = await ctx.app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong-password' }),
    });
    assert.equal(limited.status, 429);
  });

  it('blocks un-tokenized /api/auth/setup in READ_ONLY_MODE', async () => {
    const { ctx } = makeApp({ readOnly: true });
    const blocked = await ctx.app.request('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'hijack', password: 'Password#123' }),
    });
    assert.equal(blocked.status, 403);
  });

  it('clearDemoLibrary preserves another user non-empty collection and cleans orphaned demo states', async () => {
    const { ctx } = makeApp();
    const { cookie: adminCookie, userId: adminId } = await setupAdminSession(ctx);
    const { userId: otherId } = await createInviteAndRegisterUser(ctx, adminCookie, {
      username: 'member1',
      password: 'Password#123',
    });

    // Insert a demo movie & a real movie
    ctx.db
      .prepare(
        `INSERT INTO media_items (tmdb_id, media_type, title_zh, title_original, release_year)
         VALUES (910001, 'movie', '演示影片', 'Demo Film', 2026),
                (603, 'movie', '黑客帝国', 'The Matrix', 1999)`
      )
      .run();

    // Admin has orphaned demo state and empty default demo collection
    ctx.db
      .prepare(
        `INSERT INTO userdata.user_states (user_id, tmdb_id, media_type, status)
         VALUES (?, 910001, 'movie', 'watched'), (?, 603, 'movie', 'watched')`
      )
      .run(adminId, otherId);

    const adminColId = Number(
      ctx.db
        .prepare(`INSERT INTO userdata.collections (user_id, name) VALUES (?, '雨夜科幻片单')`)
        .run(adminId).lastInsertRowid
    );
    ctx.db
      .prepare(`INSERT INTO userdata.collection_items (collection_id, tmdb_id, media_type, sort_order) VALUES (?, 910001, 'movie', 0)`)
      .run(adminColId);

    // Other user has a collection with the same name containing a REAL movie
    const otherColId = Number(
      ctx.db
        .prepare(`INSERT INTO userdata.collections (user_id, name) VALUES (?, '雨夜科幻片单')`)
        .run(otherId).lastInsertRowid
    );
    ctx.db
      .prepare(`INSERT INTO userdata.collection_items (collection_id, tmdb_id, media_type, sort_order) VALUES (?, 603, 'movie', 0)`)
      .run(otherColId);

    clearDemoLibrary(ctx.db, ctx.configManager.mediaDir, adminId);

    // Demo user_state cleaned up; real user_state preserved
    const demoStates = ctx.db
      .prepare(`SELECT COUNT(*) AS cnt FROM userdata.user_states WHERE tmdb_id = 910001`)
      .get() as { cnt: number };
    assert.equal(demoStates.cnt, 0);
    const realStates = ctx.db
      .prepare(`SELECT COUNT(*) AS cnt FROM userdata.user_states WHERE tmdb_id = 603`)
      .get() as { cnt: number };
    assert.equal(realStates.cnt, 1);

    // Admin's empty demo collection removed; other user's non-empty collection preserved
    const adminCol = ctx.db
      .prepare(`SELECT id FROM userdata.collections WHERE id = ?`)
      .get(adminColId);
    assert.equal(adminCol, undefined);
    const otherCol = ctx.db
      .prepare(`SELECT id FROM userdata.collections WHERE id = ?`)
      .get(otherColId);
    assert.ok(otherCol);
  });
});
