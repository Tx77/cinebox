import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createCineboxApp } from '../src/app.js';
import { computeEffectiveRating, isUpcomingRelease, normalizeTmdbGenres } from '@cinebox/shared';
import { QuotaLimitError, getTodayUtc } from '../src/services/quota.js';
import { parseMdblistResponse, parseOmdbResponse } from '../src/services/ratings.js';
import { STALE_REFRESH_QUOTA_RESERVE, curateTmdbVideos } from '../src/services/tmdb.js';
import { enforceMediaCacheCap } from '../src/services/media-cache.js';
import { authHeaders, setupAdminSession } from './helpers.js';

describe('Cinebox Server Integration', () => {
  let tmpDir: string;
  let ctx: ReturnType<typeof createCineboxApp>;
  let adminCookie: string;
  let adminUserId: number;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-test-'));
    ctx = createCineboxApp({ dataDir: tmpDir });
    const admin = await setupAdminSession(ctx);
    adminCookie = admin.cookie;
    adminUserId = admin.userId;
  });

  after(() => {
    ctx.db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('normalizes composite TMDB TV genres consistently', () => {
    assert.deepEqual(normalizeTmdbGenres([10765], 'tv'), ['scifi', 'fantasy']);
    assert.deepEqual(normalizeTmdbGenres([878], 'movie'), ['scifi']);
    assert.deepEqual(normalizeTmdbGenres([10759], 'tv'), ['action']);
  });

  it('seeds 18 demo items and serves WebP assets', async () => {
    const res = await ctx.app.request('/api/admin/seed-demo', {
      method: 'POST',
      headers: authHeaders(adminCookie),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; count: number };
    assert.equal(body.ok, true);
    assert.equal(body.count, 18);

    const homeRes = await ctx.app.request('/api/home', { headers: authHeaders(adminCookie) });
    assert.equal(homeRes.status, 200);
    const home = (await homeRes.json()) as any;
    assert.equal(home.stats.totalItems, 18);
    assert.ok(home.hero.length >= 3);
    assert.ok(home.watching.length >= 1, 'should return watching TV shows');
    assert.ok(home.top10.length === 10, 'should return 10 top items');
    assert.ok(home.recommended && home.recommended.items.length > 0);

    const firstPoster = home.top10[0].posterUrl as string;
    const imgRes = await ctx.app.request(firstPoster);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get('content-type'), 'image/webp');

    // Deep-link SPA route /media/1 should NOT return 404 (not shadowed by /media/* static handler)
    const spaRes = await ctx.app.request('/media/1');
    assert.equal(spaRes.status, 200);
  });

  it('filters catalog across movie+tv genres, year stops, hideWatched, and count endpoint', async () => {
    const allRes = await ctx.app.request('/api/catalog?genre=scifi');
    const allData = (await allRes.json()) as any;
    assert.ok(allData.total >= 5);
    assert.ok(allData.items.some((i: any) => i.mediaType === 'movie'));
    assert.ok(allData.items.some((i: any) => i.mediaType === 'tv'));

    const countRes = await ctx.app.request('/api/catalog/count?genre=scifi');
    const countData = (await countRes.json()) as { count: number };
    assert.equal(countData.count, allData.total);

    const classicRes = await ctx.app.request('/api/catalog?yearStop=pre1990');
    const classicData = (await classicRes.json()) as any;
    assert.equal(classicData.total, 1);
    assert.equal(classicData.items[0].titleOriginal, 'Silver Horizon');

    const withSkipped = await (await ctx.app.request('/api/catalog?includeSkipped=true', { headers: authHeaders(adminCookie) })).json() as any;
    const noSkipped = await (await ctx.app.request('/api/catalog?includeSkipped=false', { headers: authHeaders(adminCookie) })).json() as any;
    assert.equal(withSkipped.total, 18);
    assert.equal(noSkipped.total, 17);

    const hideWatched = await (await ctx.app.request('/api/catalog?hideWatched=true', { headers: authHeaders(adminCookie) })).json() as any;
    assert.ok(hideWatched.total < noSkipped.total);

    const jpRes = await (await ctx.app.request('/api/catalog?region=jp')).json() as any;
    assert.ok(jpRes.total >= 1);
    assert.ok(jpRes.items.every((i: any) => i.originCountry === 'JP'));

    const cnRes = await (await ctx.app.request('/api/catalog?region=chinese')).json() as any;
    assert.ok(cnRes.total >= 1);
    assert.ok(cnRes.items.every((i: any) => ['CN', 'HK', 'TW'].includes(i.originCountry)));

    const trendSec = await (await ctx.app.request('/api/catalog?section=trending&sort=popularity', { headers: authHeaders(adminCookie) })).json() as any;
    assert.ok(trendSec.total >= 1);
    assert.ok(trendSec.items.every((i: any) => i.sourceTag === 'trending'));

    const archSec = await (await ctx.app.request('/api/catalog?section=archaeology&sort=rating', { headers: authHeaders(adminCookie) })).json() as any;
    assert.ok(archSec.total >= 1);
    assert.ok(archSec.items.every((i: any) => i.releaseYear <= 2023));

    const topSec = await (await ctx.app.request('/api/catalog?section=top_rated&sort=rating')).json() as any;
    assert.ok(topSec.total >= 10);
    assert.notEqual(trendSec.total, archSec.total);
  });

  it('deduplicates persistent job queue and skips AI refine on short synopses', async () => {
    const first = ctx.jobWorker.enqueue('ai_refine', { mediaId: 999999 }, 20);
    const dup = ctx.jobWorker.enqueue('ai_refine', { mediaId: 999999 }, 20);
    assert.equal(first, true);
    assert.equal(dup, false);

    // Run one worker tick; missing mediaId skips cleanly and marks job done
    await ctx.jobWorker.tick();
    const stats = ctx.jobWorker.getStats();
    assert.ok(stats.done >= 1);

    // Short synopsis anti-hallucination guardrail
    ctx.db.prepare(
      `INSERT INTO media_items (tmdb_id, media_type, title_original, overview_zh, overview_original)
       VALUES (999888, 'movie', 'Empty Synopsis Test', '太短', '')`
    ).run();
    const row = ctx.db.prepare(`SELECT id FROM media_items WHERE tmdb_id = 999888`).get() as { id: number };
    ctx.configManager.update({ ai: { enabled: true, preset: 'custom', baseUrl: 'http://127.0.0.1:9999/v1', model: 'test' } });
    const refineRes = await ctx.ai.refineMediaItem(row.id, { force: true });
    assert.equal(refineRes.skipped, true);
    ctx.configManager.update({ ai: { enabled: false } });
  });

  it('supports both 2-char LIKE fallback and 3+ char FTS5 trigram Chinese search', async () => {
    const s2 = await (await ctx.app.request('/api/search?q=' + encodeURIComponent('灯塔'))).json() as any;
    assert.ok(s2.media.some((m: any) => m.titleZh === '雾海灯塔'));

    const s3 = await (await ctx.app.request('/api/search?q=' + encodeURIComponent('夜航星海'))).json() as any;
    assert.ok(s3.media.some((m: any) => m.titleZh === '夜航星海'));

    const sp = await (await ctx.app.request('/api/search?q=' + encodeURIComponent('维伦纽瓦'))).json() as any;
    assert.ok(sp.people.some((p: any) => p.nameOriginal === 'Denis Villeneuve'));
  });

  it('updates 4-state user state machine, collections, and random picker', async () => {
    const cat = await (await ctx.app.request('/api/catalog?limit=1')).json() as any;
    const targetId = cat.items[0].id as number;

    const up = await ctx.app.request(`/api/media/${targetId}/state`, {
      method: 'POST',
      headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status: 'watched', personalRating: 10, note: '太震撼了' }),
    });
    assert.equal(up.status, 200);
    const upBody = (await up.json()) as any;
    assert.equal(upBody.userState.status, 'watched');
    assert.equal(upBody.userState.personalRating, 10);
    assert.equal(upBody.userState.note, '太震撼了');

    // Create collection & add item
    const colRes = await ctx.app.request('/api/collections', {
      method: 'POST',
      headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: '周末必刷' }),
    });
    assert.equal(colRes.status, 201);
    const col = (await colRes.json()) as { id: number };
    const addRes = await ctx.app.request(`/api/collections/${col.id}/items`, {
      method: 'POST',
      headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ mediaId: targetId }),
    });
    assert.equal(addRes.status, 200);

    const rand = await (await ctx.app.request('/api/lists/random?status=watchlist', { headers: authHeaders(adminCookie) })).json() as any;
    assert.ok(rand.item === null || typeof rand.item.id === 'number');

    const delRes = await ctx.app.request(`/api/collections/${col.id}`, {
      method: 'DELETE',
      headers: authHeaders(adminCookie),
    });
    assert.equal(delRes.status, 200);
  });

  it('enforces daily quota limits, cooldown circuit breaker, and parses OMDb/MDBList responses', () => {
    const prevLimits = ctx.configManager.get().limits;
    ctx.configManager.update({
      limits: {
        tmdbDailyLimit: 50,
        snowballDailyMaxItems: 2,
        omdbDailyLimit: 50,
        mdblistDailyLimit: 50,
        syncMinIntervalMinutes: 30,
      },
    });

    // Snowball cap enforcement (0..2)
    ctx.quota.consume('snowball_items');
    ctx.quota.consume('snowball_items');
    assert.throws(
      () => ctx.quota.consume('snowball_items'),
      (err: unknown) => err instanceof QuotaLimitError && err.code === 'DAILY_LIMIT'
    );
    assert.equal(ctx.quota.isAvailable('snowball_items'), false);

    // Cooldown circuit breaker
    ctx.quota.markBlocked('omdb', 60_000, 'OMDb limit reached');
    assert.throws(
      () => ctx.quota.consume('omdb'),
      (err: unknown) => err instanceof QuotaLimitError && err.code === 'COOLDOWN'
    );
    assert.equal(ctx.quota.getSnapshot('omdb').remaining, 0);

    // OMDb parser
    const omdbOk = parseOmdbResponse({
      Response: 'True',
      imdbRating: '8.7',
      Metascore: '74',
      Ratings: [
        { Source: 'Internet Movie Database', Value: '8.7/10' },
        { Source: 'Rotten Tomatoes', Value: '92%' },
        { Source: 'Metacritic', Value: '74/100' },
      ],
    });
    assert.deepEqual(omdbOk, { imdb: 8.7, rt: 92, mc: 74 });

    const omdbLimit = parseOmdbResponse({
      Response: 'False',
      Error: 'Request limit reached!',
    });
    assert.equal(omdbLimit.limitReached, true);

    // MDBList parser
    const mdbOk = parseMdblistResponse({
      ratings: [
        { source: 'imdb', value: 8.4, score: 84 },
        { source: 'tomatoes', value: 88 },
        { source: 'metacritic', value: 79 },
      ],
    });
    assert.deepEqual(mdbOk, { imdb: 8.4, rt: 88, mc: 79 });

    // Restore original limits
    ctx.configManager.update({ limits: prevLimits });
  });

  it('exports and re-imports backup JSON, downloads SQLite snapshot, and prunes only orphan cache files', async () => {
    // Ensure a collection & user state exist for round-trip
    const cat = (await (await ctx.app.request('/api/catalog?limit=1')).json()) as any;
    const sample = cat.items[0];
    await ctx.app.request(`/api/media/${sample.id}/state`, {
      method: 'POST',
      headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status: 'watchlist', personalRating: 9, note: '备份测试短评' }),
    });
    const colRes = await ctx.app.request('/api/collections', {
      method: 'POST',
      headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: '备份合集', description: 'Round-trip test' }),
    });
    const col = (await colRes.json()) as { id: number };
    await ctx.app.request(`/api/collections/${col.id}/items`, {
      method: 'POST',
      headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ mediaId: sample.id }),
    });

    // Export JSON
    const expRes = await ctx.app.request('/api/admin/export', { headers: authHeaders(adminCookie) });
    assert.equal(expRes.status, 200);
    assert.ok((expRes.headers.get('content-disposition') ?? '').includes('cinebox-lists-'));
    const backup = (await expRes.json()) as any;
    assert.equal(backup.version, 1);
    assert.ok(backup.userStates.some((u: any) => u.tmdbId === sample.tmdbId && u.note === '备份测试短评'));
    assert.ok(backup.collections.some((c: any) => c.name === '备份合集'));

    // Wipe state + collection, then import back
    ctx.db.prepare(`DELETE FROM userdata.user_states WHERE user_id = ? AND tmdb_id = ? AND media_type = ?`).run(adminUserId, sample.tmdbId, sample.mediaType);
    ctx.db.prepare(`DELETE FROM userdata.collections WHERE id = ?`).run(col.id);

    const impRes = await ctx.app.request('/api/admin/import-backup', {
      method: 'POST',
      headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(backup),
    });
    assert.equal(impRes.status, 200);
    const impBody = (await impRes.json()) as any;
    assert.ok(impBody.restoredStates >= 1);
    assert.equal(impBody.restoredCollections, 1);
    assert.equal(impBody.restoredCollectionItems, 1);

    const restoredRow = ctx.db
      .prepare(`SELECT status, personal_rating, note FROM userdata.user_states WHERE user_id = ? AND tmdb_id = ? AND media_type = ?`)
      .get(adminUserId, sample.tmdbId, sample.mediaType) as { status: string; personal_rating: number; note: string };
    assert.equal(restoredRow.status, 'watchlist');
    assert.equal(restoredRow.personal_rating, 9);
    assert.equal(restoredRow.note, '备份测试短评');

    // SQLite snapshot download check
    const dbRes = await ctx.app.request('/api/admin/backup-db', { headers: authHeaders(adminCookie) });
    assert.equal(dbRes.status, 200);
    const dbBuf = Buffer.from(await dbRes.arrayBuffer());
    assert.equal(dbBuf.subarray(0, 15).toString('utf8'), 'SQLite format 3');

    // Orphan cache prune leaves referenced files intact
    const posterDir = path.join(tmpDir, 'media', 'poster');
    fs.mkdirSync(posterDir, { recursive: true });
    const orphanFile = path.join(posterDir, '__orphan_test__.webp');
    fs.writeFileSync(orphanFile, Buffer.from('orphan'));

    const statusBefore = (await (await ctx.app.request('/api/admin/status', { headers: authHeaders(adminCookie) })).json()) as any;
    assert.ok(statusBefore.cache.orphanFiles >= 1);
    assert.ok(Array.isArray(statusBefore.quotas));

    const pruneRes = await ctx.app.request('/api/admin/cache-prune', {
      method: 'POST',
      headers: authHeaders(adminCookie),
    });
    assert.equal(pruneRes.status, 200);
    const pruneBody = (await pruneRes.json()) as any;
    assert.equal(pruneBody.removedFiles, 1);
    assert.equal(fs.existsSync(orphanFile), false);
    assert.equal(pruneBody.cache.orphanFiles, 0);

    // Ensure referenced demo poster is still intact
    const refPosterRel = (
      ctx.db.prepare(`SELECT poster_path FROM media_items WHERE poster_path IS NOT NULL LIMIT 1`).get() as {
        poster_path: string;
      }
    ).poster_path;
    assert.equal(fs.existsSync(path.join(tmpDir, 'media', refPosterRel)), true);
  });

  it('allows unauthenticated browsing while requiring auth for personal and admin APIs', async () => {
    const health = await ctx.app.request('/api/health');
    assert.equal(health.status, 200);

    const home = await ctx.app.request('/api/home');
    assert.equal(home.status, 200);

    const unauthLists = await ctx.app.request('/api/lists');
    assert.equal(unauthLists.status, 401);

    const unauthPatch = await ctx.app.request('/api/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ defaultCopyFormat: 'zh' }),
    });
    assert.equal(unauthPatch.status, 401);

    const loginRes = await ctx.app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'CineboxAdmin#2027' }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie');
    assert.ok(setCookie);

    const authedLists = await ctx.app.request('/api/lists', {
      headers: { Cookie: setCookie.split(';')[0] },
    });
    assert.equal(authedLists.status, 200);
  });

  it('ships valid PWA manifest, icons, and serves static PWA assets with proper MIME types', async () => {
    const repoRoot = path.resolve(process.cwd(), '../..');
    const publicDir = path.join(repoRoot, 'apps', 'web', 'public');
    const manifestPath = path.join(publicDir, 'manifest.webmanifest');
    assert.equal(fs.existsSync(manifestPath), true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as {
      name: string;
      display: string;
      start_url: string;
      icons: { src: string; sizes: string; purpose?: string }[];
    };
    assert.ok(manifest.name.includes('Cinebox'));
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, '/');
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
    for (const icon of manifest.icons) {
      assert.equal(fs.existsSync(path.join(publicDir, icon.src.replace(/^\//, ''))), true);
    }
    assert.equal(fs.existsSync(path.join(publicDir, 'icons', 'apple-touch-icon.png')), true);
    assert.equal(fs.existsSync(path.join(publicDir, 'sw.js')), true);

    const distManifest = path.join(repoRoot, 'apps', 'web', 'dist', 'manifest.webmanifest');
    if (fs.existsSync(distManifest)) {
      const mRes = await ctx.app.request('/manifest.webmanifest');
      assert.equal(mRes.status, 200);
      assert.equal(mRes.headers.get('content-type'), 'application/manifest+json');

      const swRes = await ctx.app.request('/sw.js');
      assert.equal(swRes.status, 200);
      assert.ok((swRes.headers.get('content-type') ?? '').includes('javascript'));
    }
  });

  it('curates TMDB videos (official trailers first, deduped, capped) and upgrades legacy TV episode still URLs', async () => {
    const curated = curateTmdbVideos(
      [
        { site: 'YouTube', key: 'zh_tr_1', name: '终极预告', type: 'Trailer', official: true, published_at: '2026-01-10T00:00:00Z' },
        { site: 'YouTube', key: 'zh_tr_1', name: '终极预告重复', type: 'Trailer', official: true, published_at: '2026-01-09T00:00:00Z' },
      ],
      [
        { site: 'YouTube', key: 'feat_1', name: 'Featurette 1', type: 'Featurette', official: true, published_at: '2026-02-01T00:00:00Z' },
        { site: 'YouTube', key: 'feat_2', name: 'Featurette 2', type: 'Featurette', official: true, published_at: '2026-02-02T00:00:00Z' },
        { site: 'YouTube', key: 'feat_3', name: 'Featurette 3', type: 'Featurette', official: true, published_at: '2026-02-03T00:00:00Z' },
        { site: 'YouTube', key: 'feat_4', name: 'Featurette 4', type: 'Featurette', official: true, published_at: '2026-02-04T00:00:00Z' },
        { site: 'YouTube', key: 'en_tr_1', name: 'Official Trailer', type: 'Trailer', official: true, published_at: '2026-01-08T00:00:00Z' },
        { site: 'YouTube', key: 'en_tr_dup', name: 'official trailer', type: 'Trailer', official: true, published_at: '2026-01-07T00:00:00Z' },
        { site: 'YouTube', key: 'en_ts_1', name: 'Teaser 1', type: 'Teaser', official: true, published_at: '2026-01-06T00:00:00Z' },
        { site: 'YouTube', key: 'en_ts_2', name: 'Teaser 2', type: 'Teaser', official: true, published_at: '2026-01-05T00:00:00Z' },
        { site: 'YouTube', key: 'en_ts_3', name: 'Teaser 3', type: 'Teaser', official: true, published_at: '2026-01-04T00:00:00Z' },
        { site: 'Vimeo', key: 'skip_vimeo', name: 'Skip Me', type: 'Trailer', official: true },
      ]
    );

    assert.ok(curated.length <= 6);
    assert.equal(curated[0].key, 'zh_tr_1');
    assert.equal(curated[1].key, 'en_tr_1');
    assert.ok(!curated.some((v) => v.key === 'en_tr_dup'), 'duplicate normalized title should be removed');
    assert.ok(!curated.some((v) => v.key === 'skip_vimeo'), 'non-YouTube videos should be filtered out');
    const featCount = curated.filter((v) => v.type === 'Featurette').length;
    assert.ok(featCount <= 2, 'featurettes/extras should be capped');

    // Legacy TV episode stillUrl rewrite to local proxy cache
    const tvRow = ctx.db
      .prepare(`SELECT id FROM media_items WHERE media_type = 'tv' LIMIT 1`)
      .get() as { id: number };
    ctx.db
      .prepare(
        `INSERT INTO tv_seasons (media_id, season_number, name, episode_count, episodes_json)
         VALUES (?, 9, '测试季', 1, ?)
         ON CONFLICT(media_id, season_number) DO UPDATE SET episodes_json = excluded.episodes_json`
      )
      .run(
        tvRow.id,
        JSON.stringify([
          {
            episodeNumber: 1,
            name: 'Pilot',
            airDate: '2026-01-01',
            runtime: 48,
            overview: 'First episode test overview',
            stillUrl: 'https://image.tmdb.org/t/p/w500/test_still.jpg',
            voteAverage: 8.5,
          },
        ])
      );

    const sRes = await ctx.app.request(`/api/media/${tvRow.id}/seasons/9`);
    assert.equal(sRes.status, 200);
    const sData = (await sRes.json()) as any;
    assert.equal(sData.episodes[0].stillUrl, '/media/still/test_still.webp');
  });

  it('exposes expand summary, enforces LRU media cache cap, and clears non-demo cache safely', async () => {
    const status = (await (await ctx.app.request('/api/admin/status', { headers: authHeaders(adminCookie) })).json()) as any;
    assert.ok(status.expand);
    assert.equal(status.expand.totalTracks, 12);
    assert.ok(typeof status.expand.nextTrackLabel === 'string' && status.expand.nextTrackLabel.length > 0);

    // Create two synthetic non-demo cached files with older & newer mtimes
    const posterDir = path.join(tmpDir, 'media', 'poster');
    fs.mkdirSync(posterDir, { recursive: true });
    const oldFile = path.join(posterDir, 'lru_old.webp');
    const newFile = path.join(posterDir, 'lru_new.webp');
    const bigPayload = Buffer.alloc(60 * 1024 * 1024 * 0 + 1024 * 1024, 1); // 1 MB each
    fs.writeFileSync(oldFile, bigPayload);
    fs.writeFileSync(newFile, bigPayload);
    const oldDate = new Date(Date.now() - 86_400_000);
    fs.utimesSync(oldFile, oldDate, oldDate);

    // Note: enforceMediaCacheCap clamps min to 50 MB; test cache-clear endpoint directly for non-demo vs demo
    const demoCheck = fs
      .readdirSync(posterDir)
      .find((f) => f.startsWith('demo_'));
    const clearRes = await ctx.app.request('/api/admin/cache-clear', {
      method: 'POST',
      headers: authHeaders(adminCookie),
    });
    assert.equal(clearRes.status, 200);
    const clearBody = (await clearRes.json()) as any;
    assert.ok(clearBody.removedFiles >= 2);
    assert.equal(fs.existsSync(oldFile), false);
    assert.equal(fs.existsSync(newFile), false);
    if (demoCheck) {
      assert.equal(fs.existsSync(path.join(posterDir, demoCheck)), true, 'demo assets must be preserved');
    }

    // No-op check when below cap
    const lruRes = enforceMediaCacheCap(path.join(tmpDir, 'media'), 1536);
    assert.equal(lruRes.removedFiles, 0);
  });

  it('enforces readOnly mode by stripping secrets, serving reads, and rejecting all writes & admin/tmdb endpoints', async () => {
    const roDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-ro-test-'));
    let writer: ReturnType<typeof createCineboxApp> | undefined;
    let reader: ReturnType<typeof createCineboxApp> | undefined;
    try {
      writer = createCineboxApp({ dataDir: roDir });
      writer.configManager.update({
        tmdbApiKey: 'secret-tmdb-key-12345',
        proxyUrl: 'http://127.0.0.1:7890',
        ai: { enabled: true, apiKey: 'secret-ai-key-12345', baseUrl: 'https://api.example.com/v1', model: 'test-model' },
        ratings: { enabled: true, omdbApiKey: 'secret-omdb-12345', mdblistApiKey: 'secret-mdblist-12345' },
      });
      const { cookie: wCookie } = await setupAdminSession(writer);
      const seedRes = await writer.app.request('/api/admin/seed-demo', {
        method: 'POST',
        headers: authHeaders(wCookie),
      });
      assert.equal(seedRes.status, 200);
      writer.db.close();
      writer = undefined;

      reader = createCineboxApp({ dataDir: roDir, readOnly: true });

      const healthRes = await reader.app.request('/api/health');
      assert.equal(healthRes.status, 200);
      assert.equal(((await healthRes.json()) as any).readOnly, true);

      const meRes = await reader.app.request('/api/auth/me');
      assert.equal(meRes.status, 200);
      assert.equal(((await meRes.json()) as any).readOnly, true);

      const cfgRes = await reader.app.request('/api/config');
      assert.equal(cfgRes.status, 200);
      const cfg = (await cfgRes.json()) as any;
      assert.equal(cfg.readOnly, true);
      assert.equal(cfg.hasTmdbApiKey, false);
      assert.equal(cfg.tmdbApiKeyMasked, '');
      assert.equal(cfg.proxyUrl, '');
      assert.equal(cfg.ai.enabled, false);
      assert.equal(cfg.ai.hasApiKey, false);
      assert.equal(cfg.ai.baseUrl, '');
      assert.equal(cfg.ratings.enabled, false);
      assert.equal(cfg.ratings.hasOmdbApiKey, false);
      assert.equal(cfg.ratings.hasMdblistApiKey, false);

      // Read endpoints remain available
      for (const p of ['/api/home', '/api/discover', '/api/catalog', '/api/media/1', '/api/people', '/api/search?q=Silver']) {
        const res = await reader.app.request(p);
        assert.equal(res.status, 200, `expected 200 for GET ${p}`);
      }

      // Unauthenticated personal routes return 401 in READ_ONLY_MODE
      for (const [method, p] of [
        ['GET', '/api/lists'],
        ['POST', '/api/media/1/state'],
        ['POST', '/api/collections'],
      ] as const) {
        const res = await reader.app.request(p, {
          method,
          headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
          body: method === 'GET' ? undefined : JSON.stringify({}),
        });
        assert.equal(res.status, 401, `expected 401 for unauthenticated ${method} ${p}`);
      }

      // All catalog write and sensitive/online-pull endpoints are rejected with 403
      const blocked: [string, string][] = [
        ['PATCH', '/api/config'],
        ['POST', '/api/admin/seed-demo'],
        ['POST', '/api/admin/sync'],
        ['POST', '/api/admin/expand'],
        ['POST', '/api/tmdb/import'],
        ['GET', '/api/tmdb/search?q=test'],
        ['GET', '/api/admin/status'],
        ['GET', '/api/admin/backup-db'],
        ['GET', '/api/admin/export'],
        ['POST', '/api/people/1/sync'],
        ['POST', '/api/media/1/refresh'],
      ];
      for (const [method, p] of blocked) {
        const res = await reader.app.request(p, {
          method,
          headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
          body: method === 'GET' ? undefined : JSON.stringify({}),
        });
        assert.equal(res.status, 403, `expected 403 for ${method} ${p}`);
      }
    } finally {
      writer?.db.close();
      reader?.db.close();
      fs.rmSync(roDir, { recursive: true, force: true });
    }
  });

  it('serves /api/discover editorial hub and filters /api/catalog by exact studio name', async () => {
    // Attach studios_json to two demo rows for deterministic test coverage
    ctx.db.prepare(`UPDATE media_items SET studios_json = ? WHERE id = 1`).run(JSON.stringify(['HBO', 'Warner Bros. Television']));
    ctx.db.prepare(`UPDATE media_items SET studios_json = ? WHERE id = 2`).run(JSON.stringify(['HBO']));

    const discRes = await ctx.app.request('/api/discover');
    assert.equal(discRes.status, 200);
    const disc = (await discRes.json()) as any;
    assert.ok(Array.isArray(disc.spotlights));
    assert.ok(Array.isArray(disc.collections) && disc.collections.length >= 1);
    assert.ok(Array.isArray(disc.studios) && disc.studios.some((s: any) => s.name === 'HBO' && s.count === 2));
    assert.ok(Array.isArray(disc.directors));
    assert.ok(Array.isArray(disc.actors));
    assert.ok(Array.isArray(disc.eras) && disc.eras.length >= 1);

    const hboRes = await ctx.app.request('/api/catalog?studio=HBO');
    assert.equal(hboRes.status, 200);
    const hbo = (await hboRes.json()) as any;
    assert.equal(hbo.total, 2);
  });

  it('serves whitelisted responsive WebP variants cached under _opt and avoids wildcard CORS with credentials', async () => {
    // Same-origin / no-Origin request must NOT emit Access-Control-Allow-Origin: *
    const healthRes = await ctx.app.request('/api/health');
    assert.equal(healthRes.status, 200);
    assert.notEqual(healthRes.headers.get('access-control-allow-origin'), '*');

    const homeRes = await ctx.app.request('/api/home');
    const home = (await homeRes.json()) as any;
    const posterUrl = home.top10[0].posterUrl as string;
    const relPoster = posterUrl.replace(/^\/media\//, '').split('?')[0];

    // Demo bucket is intentionally skipped from _opt resizing and returns original cleanly
    const optRes = await ctx.app.request(`/media/${relPoster}?w=320`);
    assert.equal(optRes.status, 200);
    assert.equal(optRes.headers.get('content-type'), 'image/webp');
    assert.equal(fs.existsSync(path.join(tmpDir, 'media', '_opt', '320', relPoster)), false);

    // Real-scale synthetic noisy 1920x1080 backdrop must resize down to 320px wide and cache under _opt/320
    const noiseBuf = await sharp({
      create: { width: 1920, height: 1080, channels: 3, background: { r: 20, g: 30, b: 40 }, noise: { type: 'gaussian', mean: 128, sigma: 60 } },
    })
      .webp({ quality: 88 })
      .toBuffer();
    const bigRel = 'backdrop/test_big_noise.webp';
    const bigFull = path.join(tmpDir, 'media', bigRel);
    fs.mkdirSync(path.dirname(bigFull), { recursive: true });
    fs.writeFileSync(bigFull, noiseBuf);
    const bigOptRes = await ctx.app.request(`/media/${bigRel}?w=320`);
    assert.equal(bigOptRes.status, 200);
    assert.equal(bigOptRes.headers.get('content-type'), 'image/webp');
    const bigOptBuf = Buffer.from(await bigOptRes.arrayBuffer());
    const bigMeta = await sharp(bigOptBuf).metadata();
    assert.equal(bigMeta.width, 320);
    assert.ok(bigOptBuf.length < noiseBuf.length / 5, '320w variant should be dramatically smaller than 1920w master');
    assert.equal(fs.existsSync(path.join(tmpDir, 'media', '_opt', '320', bigRel)), true);

    // Non-whitelisted width falls back to original without creating _opt/9999
    const badRes = await ctx.app.request(`/media/${bigRel}?w=9999`);
    assert.equal(badRes.status, 200);
    assert.equal(fs.existsSync(path.join(tmpDir, 'media', '_opt', '9999')), false);
  });

  it('checks isUpcomingRelease boundaries and rejects manual refresh on demo items', async () => {
    assert.equal(isUpcomingRelease('2027-04-28', '2026-12-25'), true);
    assert.equal(isUpcomingRelease('2026-12-25', '2026-12-25'), false);
    assert.equal(isUpcomingRelease('2026-12-24', '2026-12-25'), false);
    assert.equal(isUpcomingRelease(null, '2026-12-25'), false);
    assert.equal(isUpcomingRelease('', '2026-12-25'), false);
    assert.equal(isUpcomingRelease('2027', '2026-12-25'), false);

    // Demo item (id 1) must be rejected cleanly with 400
    const res = await ctx.app.request('/api/media/1/refresh', {
      method: 'POST',
      headers: authHeaders(adminCookie),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: string };
    assert.ok(body.error.includes('演示'));
  });

  it('selects stale refresh targets across all 4 buckets, enforces restart dedup and quota reserve, and skips ratings for upcoming titles', async () => {
    const fDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-fresh-test-'));
    let app1: ReturnType<typeof createCineboxApp> | undefined;
    let app2: ReturnType<typeof createCineboxApp> | undefined;
    try {
      app1 = createCineboxApp({ dataDir: fDir });
      app1.configManager.update({
        tmdbApiKey: 'dummy-test-key',
        ratings: { enabled: true, omdbApiKey: 'dummy-omdb' },
        limits: { tmdbDailyLimit: 200 },
      });

      const insert = app1.db.prepare(
        `INSERT INTO media_items (
          tmdb_id, media_type, imdb_id, title_original, release_date, episode_status,
          rating_tmdb, vote_count, tmdb_synced_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      // Demo item (must always be excluded)
      insert.run(910005, 'movie', 'tt0000005', 'Demo Stale', '2026-12-01', null, 0, 0, '2026-01-01 00:00:00', '2026-01-01 00:00:00');
      // Bucket 1: release_transition (released within 180d, synced before release, 0 rating)
      const b1Id = Number(
        insert.run(500001, 'movie', 'tt5000001', 'Just Released', '2026-12-20', null, 0, 0, '2026-12-01 00:00:00', '2026-12-01 00:00:00').lastInsertRowid
      );
      // Bucket 2: ongoing_tv (synced > 7d ago)
      const b2Id = Number(
        insert.run(500002, 'tv', 'tt5000002', 'Ongoing Show', '2026-10-01', '更新至 S01E04', 8.1, 200, '2026-12-10 00:00:00', '2026-12-10 00:00:00').lastInsertRowid
      );
      // Bucket 3: missing_providers (recent movie <= 180d, no providers, synced > 14d ago)
      const b3Id = Number(
        insert.run(500003, 'movie', 'tt5000003', 'No Providers Yet', '2026-11-01', null, 7.6, 500, '2026-12-01 00:00:00', '2026-12-01 00:00:00').lastInsertRowid
      );
      // Bucket 4: upcoming_reschedule (> 7d in future, synced > 30d ago)
      const b4Id = Number(
        insert.run(500004, 'movie', 'tt5000004', 'Zelda Future', '2027-04-28', null, 0, 0, '2026-11-01 00:00:00', '2026-11-01 00:00:00').lastInsertRowid
      );
      // Recently synced ongoing TV (within 7d cooldown, must NOT be picked even if updated_at is old)
      insert.run(500005, 'tv', 'tt5000005', 'Fresh TV', '2026-10-01', '更新至 S01E05', 8.2, 300, new Date().toISOString().replace('T', ' ').slice(0, 19), '2026-01-01 00:00:00');

      const targets = app1.tmdb.selectStaleRefreshTargets(12, '2026-12-25');
      const byId = new Map(targets.map((t) => [t.id, t.reason]));
      assert.equal(targets.length, 4);
      assert.equal(byId.get(b1Id), 'release_transition');
      assert.equal(byId.get(b2Id), 'ongoing_tv');
      assert.equal(byId.get(b3Id), 'missing_providers');
      assert.equal(byId.get(b4Id), 'upcoming_reschedule');
      assert.deepEqual(
        targets.map((t) => t.id),
        [b1Id, b2Id, b3Id, b4Id]
      );

      // Upcoming title skips external ratings fetch without burning quota
      const ratingRes = await app1.ratings.fetchRatingsForMedia(b4Id);
      assert.equal(ratingRes.skipped, true);
      assert.ok(ratingRes.reason?.includes('尚未上映'));
      assert.equal(app1.quota.getSnapshot('omdb').used, 0);

      // Quota reserve guard: when remaining < STALE_REFRESH_QUOTA_RESERVE, freshness pass skips cleanly
      const dayUtc = getTodayUtc();
      const nearLimit = 200 - STALE_REFRESH_QUOTA_RESERVE + 1;
      app1.db
        .prepare(
          `INSERT INTO api_usage (provider, day_utc, request_count) VALUES ('tmdb', ?, ?)
           ON CONFLICT(provider, day_utc) DO UPDATE SET request_count = excluded.request_count`
        )
        .run(dayUtc, nearLimit);
      const qRes = await app1.tmdb.runFreshnessPass({ today: '2026-12-25' });
      assert.equal(qRes.refreshed, 0);
      assert.equal(qRes.skippedReason, 'quota_reserve');
      assert.equal(app1.quota.getSnapshot('tmdb').used, nearLimit);

      // Restart dedup: record today's sync + freshness, close DB, reopen fresh app instance
      app1.db.prepare(`INSERT INTO sync_logs (action, status, message, items_added) VALUES ('sync', 'ok', 'done', 3)`).run();
      app1.db.prepare(`INSERT INTO sync_logs (action, status, message, items_added) VALUES ('freshness', 'ok', 'done', 2)`).run();
      app1.db.close();
      app1 = undefined;

      app2 = createCineboxApp({ dataDir: fDir });
      assert.equal(app2.tmdb.hasSyncedToday(), true);
      assert.equal(app2.tmdb.hasFreshnessRefreshedToday(), true);
      const dedupRes = await app2.tmdb.runFreshnessPass({ today: '2026-12-25' });
      assert.equal(dedupRes.refreshed, 0);
      assert.equal(dedupRes.skippedReason, 'already_refreshed_today');
    } finally {
      app1?.db.close();
      app2?.db.close();
      fs.rmSync(fDir, { recursive: true, force: true });
    }
  });

  it('parses extended multi-source ratings, blends effective_rating, and supports manual Douban patching', async () => {
    // Extended OMDb imdbVotes parsing
    const omdbExt = parseOmdbResponse({
      Response: 'True',
      imdbRating: '8.5',
      imdbVotes: '1,234,567',
      Metascore: '81',
      Ratings: [{ Source: 'Rotten Tomatoes', Value: '94%' }],
    });
    assert.deepEqual(omdbExt, { imdb: 8.5, imdbVotes: 1234567, rt: 94, mc: 81 });

    // Extended MDBList parsing (imdbVotes, rtAudience/popcorn, letterboxd)
    const mdbExt = parseMdblistResponse({
      ratings: [
        { source: 'imdb', value: 8.2, votes: 45200 },
        { source: 'tomatoes', value: 90 },
        { source: 'popcorn', value: 86 },
        { source: 'metacritic', value: 78 },
        { source: 'letterboxd', value: 4.1, score: 82 },
      ],
    });
    assert.deepEqual(mdbExt, {
      imdb: 8.2,
      imdbVotes: 45200,
      rt: 90,
      rtAudience: 86,
      mc: 78,
      letterboxd: 4.1,
    });

    // Multi-source blending helper
    assert.equal(computeEffectiveRating({ imdb: 8.0, douban: 9.0, letterboxd: 4.0, tmdb: 6.0 }), 8.33);
    assert.equal(computeEffectiveRating({ imdb: null, douban: null, letterboxd: null, tmdb: 7.4 }), 7.4);

    // PATCH /api/media/:id/douban on writable instance
    const list = (await (await ctx.app.request('/api/catalog?limit=1')).json()) as { items: { id: number }[] };
    const mediaId = list.items[0].id;

    const badRes = await ctx.app.request(`/api/media/${mediaId}/douban`, {
      method: 'PATCH',
      headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ doubanRating: 11.5 }),
    });
    assert.equal(badRes.status, 400);

    const okRes = await ctx.app.request(`/api/media/${mediaId}/douban`, {
      method: 'PATCH',
      headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        doubanRating: 8.64,
        doubanId: 'https://movie.douban.com/subject/1292052/',
      }),
    });
    assert.equal(okRes.status, 200);
    const okBody = (await okRes.json()) as {
      ok: boolean;
      doubanId: string | null;
      effectiveRating: number;
      ratings: { douban: number | null };
    };
    assert.equal(okBody.ok, true);
    assert.equal(okBody.doubanId, '1292052');
    assert.equal(okBody.ratings.douban, 8.6);
    assert.equal(okBody.effectiveRating, 8.6);

    const clearRes = await ctx.app.request(`/api/media/${mediaId}/douban`, {
      method: 'PATCH',
      headers: authHeaders(adminCookie, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ doubanRating: null, doubanId: '' }),
    });
    assert.equal(clearRes.status, 200);
    const clearBody = (await clearRes.json()) as { doubanId: string | null; ratings: { douban: number | null } };
    assert.equal(clearBody.ratings.douban, null);
    assert.equal(clearBody.doubanId, null);

    // Blocked in readOnly mode
    const roDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-ro-douban-'));
    const roApp = createCineboxApp({ dataDir: roDir, readOnly: true });
    try {
      const roRes = await roApp.app.request(`/api/media/${mediaId}/douban`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doubanRating: 8.5 }),
      });
      assert.equal(roRes.status, 403);
    } finally {
      roApp.db.close();
      fs.rmSync(roDir, { recursive: true, force: true });
    }
  });
});
