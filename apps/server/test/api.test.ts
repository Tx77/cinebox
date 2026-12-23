import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCineboxApp } from '../src/app.js';
import { normalizeTmdbGenres } from '@cinebox/shared';

describe('Cinebox Server Integration', () => {
  let tmpDir: string;
  let ctx: ReturnType<typeof createCineboxApp>;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-test-'));
    ctx = createCineboxApp({ dataDir: tmpDir });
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
    const res = await ctx.app.request('/api/admin/seed-demo', { method: 'POST' });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; count: number };
    assert.equal(body.ok, true);
    assert.equal(body.count, 18);

    const homeRes = await ctx.app.request('/api/home');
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

    const withSkipped = await (await ctx.app.request('/api/catalog?includeSkipped=true')).json() as any;
    const noSkipped = await (await ctx.app.request('/api/catalog?includeSkipped=false')).json() as any;
    assert.equal(withSkipped.total, 18);
    assert.equal(noSkipped.total, 17);

    const hideWatched = await (await ctx.app.request('/api/catalog?hideWatched=true')).json() as any;
    assert.ok(hideWatched.total < noSkipped.total);

    const jpRes = await (await ctx.app.request('/api/catalog?region=jp')).json() as any;
    assert.ok(jpRes.total >= 1);
    assert.ok(jpRes.items.every((i: any) => i.originCountry === 'JP'));

    const cnRes = await (await ctx.app.request('/api/catalog?region=chinese')).json() as any;
    assert.ok(cnRes.total >= 1);
    assert.ok(cnRes.items.every((i: any) => ['CN', 'HK', 'TW'].includes(i.originCountry)));

    const trendSec = await (await ctx.app.request('/api/catalog?section=trending&sort=popularity')).json() as any;
    assert.ok(trendSec.total >= 1);
    assert.ok(trendSec.items.every((i: any) => i.sourceTag === 'trending'));

    const archSec = await (await ctx.app.request('/api/catalog?section=archaeology&sort=rating')).json() as any;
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
      headers: { 'Content-Type': 'application/json' },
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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '周末必刷' }),
    });
    assert.equal(colRes.status, 201);
    const col = (await colRes.json()) as { id: number };
    const addRes = await ctx.app.request(`/api/collections/${col.id}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mediaId: targetId }),
    });
    assert.equal(addRes.status, 200);

    const rand = await (await ctx.app.request('/api/lists/random?status=watchlist')).json() as any;
    assert.ok(rand.item === null || typeof rand.item.id === 'number');

    const delRes = await ctx.app.request(`/api/collections/${col.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  });

  it('protects API when optional authPassword is enabled', async () => {
    const patchRes = await ctx.app.request('/api/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authPassword: 'secret-cinebox-pass' }),
    });
    assert.equal(patchRes.status, 200);

    const unauth = await ctx.app.request('/api/home');
    assert.equal(unauth.status, 401);

    const health = await ctx.app.request('/api/health');
    assert.equal(health.status, 200);

    const loginRes = await ctx.app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'secret-cinebox-pass' }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie');
    assert.ok(setCookie);

    const authed = await ctx.app.request('/api/home', {
      headers: { Cookie: setCookie.split(';')[0] },
    });
    assert.equal(authed.status, 200);
  });
});
