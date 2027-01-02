import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCineboxApp } from '../src/app.js';
import { authHeaders, createInviteAndRegisterUser, setupAdminSession } from './helpers.js';

describe('Phase 3 & 4 Collections Detail, Random Pick, Profile, Sessions & Export/Import', () => {
  const dirs: string[] = [];
  const apps: ReturnType<typeof createCineboxApp>[] = [];

  function makeApp(opts: { dataDir?: string; readOnly?: boolean } = {}) {
    const dir = opts.dataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-p34-test-'));
    if (!opts.dataDir) dirs.push(dir);
    const ctx = createCineboxApp({ dataDir: dir, readOnly: opts.readOnly });
    apps.push(ctx);
    return { ctx, dir };
  }

  function seedSampleLibrary(ctx: ReturnType<typeof createCineboxApp>) {
    const insMedia = ctx.db.prepare(
      `INSERT INTO media_items (tmdb_id, media_type, title_zh, title_original, release_year, runtime_minutes, rating_imdb, backdrop_path, poster_path)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const m1 = Number(insMedia.run(603, 'movie', '黑客帝国', 'The Matrix', 1999, 136, 8.7, 'backdrop/m1.webp', 'poster/m1.webp').lastInsertRowid);
    const m2 = Number(insMedia.run(157336, 'movie', '星际穿越', 'Interstellar', 2014, 169, 8.7, 'backdrop/m2.webp', 'poster/m2.webp').lastInsertRowid);
    const m3 = Number(insMedia.run(1396, 'tv', '绝命毒师', 'Breaking Bad', 2008, 45, 9.5, 'backdrop/m3.webp', 'poster/m3.webp').lastInsertRowid);
    const m4 = Number(insMedia.run(27205, 'movie', '盗梦空间', 'Inception', 2010, 148, 8.8, 'backdrop/m4.webp', 'poster/m4.webp').lastInsertRowid);

    ctx.db.prepare(`INSERT INTO media_genres (media_id, genre_key) VALUES (?, 'sci_fi')`).run(m1);
    ctx.db.prepare(`INSERT INTO media_genres (media_id, genre_key) VALUES (?, 'action')`).run(m1);
    ctx.db.prepare(`INSERT INTO media_genres (media_id, genre_key) VALUES (?, 'sci_fi')`).run(m2);
    ctx.db.prepare(`INSERT INTO media_genres (media_id, genre_key) VALUES (?, 'drama')`).run(m2);
    ctx.db.prepare(`INSERT INTO media_genres (media_id, genre_key) VALUES (?, 'crime')`).run(m3);
    ctx.db.prepare(`INSERT INTO media_genres (media_id, genre_key) VALUES (?, 'sci_fi')`).run(m4);

    const nolanId = Number(
      ctx.db
        .prepare(`INSERT INTO people (tmdb_person_id, name_zh, name_original, profile_path, known_for_role) VALUES (525, '克里斯托弗·诺兰', 'Christopher Nolan', 'profile/nolan.webp', 'director')`)
        .run().lastInsertRowid
    );
    ctx.db.prepare(`INSERT INTO media_credits (media_id, person_id, role_type, display_order) VALUES (?, ?, 'director', 0)`).run(m2, nolanId);
    ctx.db.prepare(`INSERT INTO media_credits (media_id, person_id, role_type, display_order) VALUES (?, ?, 'director', 0)`).run(m4, nolanId);

    return { m1, m2, m3, m4, nolanId };
  }

  after(() => {
    for (const ctx of apps) {
      try {
        ctx.db.close();
      } catch {
        // ignore
      }
    }
    for (const dir of dirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports collection detail, edit, pin, cover, collectionIdsByMediaId, and scoped random pick', async () => {
    const { ctx } = makeApp();
    const { m1, m2, m3 } = seedSampleLibrary(ctx);
    const { cookie: adminCookie } = await setupAdminSession(ctx);
    const alice = await createInviteAndRegisterUser(ctx, adminCookie, { username: 'alice' });
    const bob = await createInviteAndRegisterUser(ctx, adminCookie, { username: 'bob' });

    // Alice creates two collections and pins the second one
    const c1 = (await (
      await ctx.app.request('/api/collections', {
        method: 'POST',
        headers: authHeaders(alice.cookie, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name: '周末夜场', description: '待看片单' }),
      })
    ).json()) as { id: number };
    const c2 = (await (
      await ctx.app.request('/api/collections', {
        method: 'POST',
        headers: authHeaders(alice.cookie, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name: '科幻殿堂' }),
      })
    ).json()) as { id: number };

    // Add items to c2
    await ctx.app.request(`/api/collections/${c2.id}/items`, {
      method: 'POST',
      headers: authHeaders(alice.cookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ mediaId: m1 }),
    });
    await ctx.app.request(`/api/collections/${c2.id}/items`, {
      method: 'POST',
      headers: authHeaders(alice.cookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ mediaId: m2 }),
    });

    // Update c2: rename, description, pin, explicit cover, sortOrder
    const updRes = await ctx.app.request(`/api/collections/${c2.id}`, {
      method: 'PUT',
      headers: authHeaders(alice.cookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        name: '科幻经典殿堂',
        description: '精选硬科幻',
        coverTmdbId: 157336,
        coverMediaType: 'movie',
        isPinned: true,
        sortOrder: -10,
      }),
    });
    assert.equal(updRes.status, 200);
    const updated = (await updRes.json()) as any;
    assert.equal(updated.name, '科幻经典殿堂');
    assert.equal(updated.isPinned, true);
    assert.equal(updated.coverTmdbId, 157336);
    assert.ok(updated.coverUrls[0].includes('poster/m2.webp'));

    // Alice marks m1 watched with explicit date
    await ctx.app.request(`/api/media/${m1}/state`, {
      method: 'POST',
      headers: authHeaders(alice.cookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status: 'watched', personalRating: 9, note: '神作', watchedAt: '2026-11-03' }),
    });
    await ctx.app.request(`/api/media/${m3}/state`, {
      method: 'POST',
      headers: authHeaders(alice.cookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status: 'watchlist' }),
    });

    // ListsPayload returns watchedAt, isPinned, coverUrls, collectionIdsByMediaId
    const listsRes = await ctx.app.request('/api/lists', { headers: authHeaders(alice.cookie) });
    assert.equal(listsRes.status, 200);
    const lists = (await listsRes.json()) as any;
    assert.equal(lists.collections[0].id, c2.id); // pinned first
    assert.equal(lists.collections[0].isPinned, true);
    assert.equal(lists.watched[0].userState.watchedAt, '2026-11-03');
    assert.deepEqual(lists.collectionIdsByMediaId[m1], [c2.id]);
    assert.equal(lists.collections[1].id, c1.id);

    // Collection detail returns items & stats
    const detailRes = await ctx.app.request(`/api/collections/${c2.id}`, { headers: authHeaders(alice.cookie) });
    assert.equal(detailRes.status, 200);
    const detail = (await detailRes.json()) as any;
    assert.equal(detail.stats.totalCount, 2);
    assert.equal(detail.stats.movieCount, 2);
    assert.equal(detail.stats.tvCount, 0);
    assert.equal(detail.stats.watchedCount, 1);
    assert.equal(detail.stats.avgRating, 8.7);

    // Scoped random pick inside c2 never picks m3 (not in c2)
    const randRes = await ctx.app.request(`/api/lists/random?collectionId=${c2.id}&exclude=${m1}`, {
      headers: authHeaders(alice.cookie),
    });
    assert.equal(randRes.status, 200);
    const randData = (await randRes.json()) as any;
    assert.equal(randData.item.id, m2);

    // Bob cannot view, edit, or random-pick Alice's collection
    assert.equal((await ctx.app.request(`/api/collections/${c2.id}`, { headers: authHeaders(bob.cookie) })).status, 404);
    assert.equal(
      (await ctx.app.request(`/api/collections/${c2.id}`, {
        method: 'PUT',
        headers: authHeaders(bob.cookie, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name: 'Hijack' }),
      })).status,
      404
    );
    const bobRand = (await (
      await ctx.app.request(`/api/lists/random?collectionId=${c2.id}`, { headers: authHeaders(bob.cookie) })
    ).json()) as any;
    assert.equal(bobRand.item, null);
  });

  it('computes profile milestones, spectrum, directors, manages sessions, and enforces 2MB import limit in READ_ONLY_MODE', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-p4-ro-'));
    dirs.push(dir);
    const writer = createCineboxApp({ dataDir: dir });
    const { m1, m2, m4, nolanId } = seedSampleLibrary(writer);
    const { cookie: adminCookie } = await setupAdminSession(writer);
    await createInviteAndRegisterUser(writer, adminCookie, { username: 'cinephile' });
    writer.db.close();

    const ro = createCineboxApp({ dataDir: dir, readOnly: true });
    apps.push(ro);

    // Unauthenticated guests get 401
    assert.equal((await ro.app.request('/api/profile')).status, 401);
    assert.equal((await ro.app.request('/api/profile/sessions')).status, 401);
    assert.equal((await ro.app.request('/api/profile/export')).status, 401);

    // Login from two devices
    const l1 = await ro.app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Macintosh) Chrome/130.0' },
      body: JSON.stringify({ username: 'cinephile', password: 'CineboxUser#2027' }),
    });
    const cookie1 = (l1.headers.get('set-cookie') || '').split(';')[0];

    const l2 = await ro.app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (iPhone) Safari/605.1' },
      body: JSON.stringify({ username: 'cinephile', password: 'CineboxUser#2027' }),
    });
    const cookie2 = (l2.headers.get('set-cookie') || '').split(';')[0];

    // Mark 3 movies watched (2 by Nolan) with ratings & dates
    const thisYear = new Date().getFullYear();
    await ro.app.request(`/api/media/${m2}/state`, {
      method: 'POST',
      headers: authHeaders(cookie1, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status: 'watched', personalRating: 10, note: '五维度', watchedAt: `${thisYear}-01-01` }),
    });
    await ro.app.request(`/api/media/${m4}/state`, {
      method: 'POST',
      headers: authHeaders(cookie1, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status: 'watched', personalRating: 9, watchedAt: `${thisYear - 1}-06-15` }),
    });
    await ro.app.request(`/api/media/${m1}/state`, {
      method: 'POST',
      headers: authHeaders(cookie1, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status: 'watched', personalRating: 8, watchedAt: `${thisYear - 2}-03-10` }),
    });

    // Reject unsafe avatar URLs
    const badAvatar = await ro.app.request('/api/profile', {
      method: 'PUT',
      headers: authHeaders(cookie1, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ avatarUrl: 'javascript:alert(1)' }),
    });
    assert.equal(badAvatar.status, 400);

    const travAvatar = await ro.app.request('/api/profile', {
      method: 'PUT',
      headers: authHeaders(cookie1, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ avatarUrl: '/media/../config.json' }),
    });
    assert.equal(travAvatar.status, 400);

    // Update profile with favorites, banner, bio, copy format
    const putProf = await ro.app.request('/api/profile', {
      method: 'PUT',
      headers: authHeaders(cookie1, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        displayName: '暗房放映员',
        bio: '钟爱胶片与硬科幻',
        avatarUrl: '/media/poster/m2.webp',
        bannerTmdbId: 157336,
        bannerMediaType: 'movie',
        favoriteMedia: [
          { tmdbId: 157336, mediaType: 'movie' },
          { tmdbId: 157336, mediaType: 'movie' }, // duplicate should dedupe
          { tmdbId: 603, mediaType: 'movie' },
        ],
        defaultCopyFormat: 'zh',
      }),
    });
    assert.equal(putProf.status, 200);
    const updatedUser = ((await putProf.json()) as any).user;
    assert.equal(updatedUser.displayName, '暗房放映员');
    assert.equal(updatedUser.favoriteMedia.length, 2);

    // Verify GET /api/profile aggregations
    const profRes = await ro.app.request('/api/profile', { headers: authHeaders(cookie1) });
    assert.equal(profRes.status, 200);
    const prof = (await profRes.json()) as any;
    assert.equal(prof.stats.watchedCount, 3);
    assert.equal(prof.stats.watchedThisYearCount, 1);
    assert.equal(prof.stats.avgPersonalRating, 9); // (10+9+8)/3
    assert.equal(prof.stats.totalHours, Math.round((169 + 148 + 136) / 60)); // 8
    assert.equal(prof.favorites.length, 2);
    assert.equal(prof.favorites[0].tmdbId, 157336);
    assert.equal(prof.recentDiary[0].tmdbId, 157336);
    assert.equal(prof.genreSpectrum[0].genreKey, 'sci_fi');
    assert.equal(prof.genreSpectrum[0].count, 3);
    assert.equal(prof.topDirectors[0].id, nolanId);
    assert.equal(prof.topDirectors[0].watchedCount, 2);
    assert.ok(prof.bannerUrl.includes('backdrop/m2.webp'));
    assert.equal(prof.sessionsCount, 3); // 1 from registration + 2 logins

    // Sessions endpoint never leaks token_hash
    const sessRes = await ro.app.request('/api/profile/sessions', { headers: authHeaders(cookie1) });
    assert.equal(sessRes.status, 200);
    const sessText = await sessRes.text();
    assert.equal(sessText.includes('token_hash'), false);
    assert.equal(sessText.includes('tokenHash'), false);
    const sessions = JSON.parse(sessText).items as any[];
    assert.equal(sessions.length, 3);
    assert.equal(sessions.filter((s) => s.isCurrent).length, 1);
    const otherSession = sessions.find((s) => !s.isCurrent)!;

    // Revoke one specific other device session
    const delRes = await ro.app.request(`/api/profile/sessions/${otherSession.id}`, {
      method: 'DELETE',
      headers: authHeaders(cookie1),
    });
    assert.equal(delRes.status, 200);

    // Revoke all remaining other sessions (ensures cookie2 is also revoked while cookie1 stays alive)
    const delOthersRes = await ro.app.request(`/api/profile/sessions/others`, {
      method: 'DELETE',
      headers: authHeaders(cookie1),
    });
    assert.equal(delOthersRes.status, 200);
    assert.equal((await ro.app.request('/api/profile', { headers: authHeaders(cookie2) })).status, 401);
    assert.equal((await ro.app.request('/api/profile', { headers: authHeaders(cookie1) })).status, 200);

    // Export and import roundtrip (plus strict 2MB limit check)
    await ro.app.request('/api/collections', {
      method: 'POST',
      headers: authHeaders(cookie1, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: '导出合集', isPinned: true }),
    });
    const expRes = await ro.app.request('/api/profile/export', { headers: authHeaders(cookie1) });
    assert.equal(expRes.status, 200);
    const expJson = (await expRes.json()) as any;
    assert.equal(expJson.userStates.length, 3);
    assert.equal(expJson.userStates.find((s: any) => s.tmdbId === 157336).watchedAt, `${thisYear}-01-01`);
    assert.equal(expJson.collections[0].name, '导出合集');

    // Reject oversized > 2MB payload with 413
    const huge = JSON.stringify({
      version: 1,
      userStates: [],
      collections: [],
      pad: 'x'.repeat(2 * 1024 * 1024 + 128),
    });
    const hugeRes = await ro.app.request('/api/profile/import', {
      method: 'POST',
      headers: authHeaders(cookie1, { 'Content-Type': 'application/json' }),
      body: huge,
    });
    assert.equal(hugeRes.status, 413);

    // Valid import merges cleanly
    const impRes = await ro.app.request('/api/profile/import', {
      method: 'POST',
      headers: authHeaders(cookie1, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        version: 1,
        userStates: [{ tmdbId: 1396, mediaType: 'tv', status: 'watching', personalRating: 10, note: '导入' }],
        collections: [{ name: '导入合集', description: '来自 JSON', isPinned: true, items: [{ tmdbId: 1396, mediaType: 'tv' }] }],
      }),
    });
    assert.equal(impRes.status, 200);
    const impSummary = (await impRes.json()) as any;
    assert.equal(impSummary.restoredStates, 1);
    assert.equal(impSummary.restoredCollections, 1);
    assert.equal(impSummary.restoredCollectionItems, 1);

    // Revoking current session emits Set-Cookie clearing cinebox_session
    const sessAfterRes = await ro.app.request('/api/profile/sessions', { headers: authHeaders(cookie1) });
    const sessAfter = ((await sessAfterRes.json()) as any).items as any[];
    const currentSess = sessAfter.find((s) => s.isCurrent);
    assert.ok(currentSess);
    const delCurrRes = await ro.app.request(`/api/profile/sessions/${currentSess.id}`, {
      method: 'DELETE',
      headers: authHeaders(cookie1),
    });
    assert.equal(delCurrRes.status, 200);
    assert.equal(((await delCurrRes.json()) as any).revokedCurrent, true);
    const clearCookieHdr = delCurrRes.headers.get('set-cookie') ?? '';
    assert.match(clearCookieHdr, /cinebox_session=;/);
  });

  it('validates POST /api/collections cover pair, returns coverUrls, resolves /api/media/resolve, and preserves new fields in admin import-backup', async () => {
    const { ctx } = makeApp();
    const { cookie } = await setupAdminSession(ctx);

    const mId = Number(
      ctx.db
        .prepare(
          `INSERT INTO media_items (tmdb_id, media_type, title_zh, title_original, release_year, poster_path)
           VALUES (157336, 'movie', '星际穿越', 'Interstellar', 2014, 'poster/interstellar.webp')`
        )
        .run().lastInsertRowid
    );
    assert.ok(mId > 0);

    // GET /api/media/resolve resolves valid (tmdbId, mediaType) and returns 404 when missing
    const resolveOk = await ctx.app.request('/api/media/resolve?tmdbId=157336&mediaType=movie');
    assert.equal(resolveOk.status, 200);
    assert.equal(((await resolveOk.json()) as any).id, mId);
    const resolveMiss = await ctx.app.request('/api/media/resolve?tmdbId=999999&mediaType=movie');
    assert.equal(resolveMiss.status, 404);
    const resolveBad = await ctx.app.request('/api/media/resolve?tmdbId=abc&mediaType=movie');
    assert.equal(resolveBad.status, 400);

    // Unpaired coverTmdbId rejected with 400
    const badCol = await ctx.app.request('/api/collections', {
      method: 'POST',
      headers: authHeaders(cookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: '异常封面', coverTmdbId: 157336 }),
    });
    assert.equal(badCol.status, 400);

    // Paired cover populates coverUrls immediately on 201 response
    const okCol = await ctx.app.request('/api/collections', {
      method: 'POST',
      headers: authHeaders(cookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: '有封面合集', coverTmdbId: 157336, coverMediaType: 'movie' }),
    });
    assert.equal(okCol.status, 201);
    const okColJson = (await okCol.json()) as any;
    assert.deepEqual(okColJson.coverUrls, ['/media/poster/interstellar.webp?v=hd']);

    // POST /api/admin/import-backup enforces 2MB cap
    const huge = JSON.stringify({
      version: 1,
      userStates: [],
      collections: [],
      pad: 'x'.repeat(2 * 1024 * 1024 + 128),
    });
    const hugeRes = await ctx.app.request('/api/admin/import-backup', {
      method: 'POST',
      headers: authHeaders(cookie, { 'Content-Type': 'application/json' }),
      body: huge,
    });
    assert.equal(hugeRes.status, 413);

    // POST /api/admin/import-backup preserves watchedAt, isPinned, sortOrder
    const impRes = await ctx.app.request('/api/admin/import-backup', {
      method: 'POST',
      headers: authHeaders(cookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        version: 1,
        userStates: [
          {
            tmdbId: 157336,
            mediaType: 'movie',
            status: 'watched',
            personalRating: 9,
            note: '管理导入',
            watchedAt: '2025-06-15',
            updatedAt: '2026-12-01 00:00:00',
          },
        ],
        collections: [
          {
            name: '置顶备份合集',
            description: '含排序',
            isPinned: true,
            items: [{ tmdbId: 157336, mediaType: 'movie', sortOrder: 7 }],
          },
        ],
      }),
    });
    assert.equal(impRes.status, 200);
    const stateRow = ctx.db
      .prepare(`SELECT watched_at FROM userdata.user_states WHERE tmdb_id = 157336 AND media_type = 'movie'`)
      .get() as { watched_at: string };
    assert.equal(stateRow.watched_at, '2025-06-15');
    const colRow = ctx.db
      .prepare(`SELECT id, is_pinned FROM userdata.collections WHERE name = '置顶备份合集'`)
      .get() as { id: number; is_pinned: number };
    assert.equal(colRow.is_pinned, 1);
    const itemRow = ctx.db
      .prepare(`SELECT sort_order FROM userdata.collection_items WHERE collection_id = ?`)
      .get(colRow.id) as { sort_order: number };
    assert.equal(itemRow.sort_order, 7);
  });
});
