import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { HomePayload, TonightPickResponse } from '@cinebox/shared';
import { createCineboxApp } from '../src/app.js';
import { authHeaders, setupAdminSession } from './helpers.js';

function shanghaiDay(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function utcOffsetDay(offsetDays: number, now = new Date()): string {
  const base = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays);
  return new Date(base).toISOString().slice(0, 10);
}

function hasUniqueIds(ids: number[]): boolean {
  return new Set(ids).size === ids.length;
}

describe('Home Curation Engine & Tonight Picker', () => {
  const tempDirs: string[] = [];
  const openApps: ReturnType<typeof createCineboxApp>[] = [];

  function createTempApp(opts: { dataDir?: string; readOnly?: boolean } = {}) {
    let dir = opts.dataDir;
    if (!dir) {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-home-test-'));
      tempDirs.push(dir);
    }
    const ctx = createCineboxApp({ dataDir: dir, readOnly: opts.readOnly });
    openApps.push(ctx);
    return { ctx, dir };
  }

  after(() => {
    for (const ctx of openApps) {
      try {
        ctx.db.close();
      } catch {
        // already closed
      }
    }
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('creates required SQLite indexes idempotently', () => {
    const { ctx } = createTempApp();
    const rows = ctx.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name IN ('idx_media_created_at', 'idx_media_videos_media_type')`)
      .all() as { name: string }[];
    const names = new Set(rows.map((r) => r.name));
    assert.equal(names.has('idx_media_created_at'), true);
    assert.equal(names.has('idx_media_videos_media_type'), true);
  });

  it('handles an empty library gracefully', async () => {
    const { ctx } = createTempApp();

    const homeRes = await ctx.app.request('/api/home');
    assert.equal(homeRes.status, 200);
    const home = (await homeRes.json()) as HomePayload;
    assert.deepEqual(home.hero, []);
    assert.deepEqual(home.watching, []);
    assert.deepEqual(home.trending, []);
    assert.equal(home.tonightInitial, null);
    assert.equal(home.watchlistCount, 0);
    assert.deepEqual(home.top10, []);
    assert.deepEqual(home.top10Boards, { recent: [], movie: [], tv: [], all_time: [] });
    assert.equal(home.recommended, null);
    assert.deepEqual(home.trailerLounge, []);
    assert.deepEqual(home.archaeology.items, []);
    assert.deepEqual(home.genreCovers, {});
    assert.equal(home.stats.totalItems, 0);

    const tonightRes = await ctx.app.request('/api/home/tonight?mood=all');
    assert.equal(tonightRes.status, 200);
    const tonight = (await tonightRes.json()) as TonightPickResponse;
    assert.equal(tonight.item, null);
    assert.deepEqual(tonight.availableMoods, []);
  });

  it('curates the 18-item demo DB deterministically with seed reshuffling, day validation, cold-start guard, and no-repeat picking', async () => {
    const { ctx } = createTempApp();
    const { cookie, userId } = await setupAdminSession(ctx);
    const seedRes = await ctx.app.request('/api/admin/seed-demo', {
      method: 'POST',
      headers: authHeaders(cookie),
    });
    assert.equal(seedRes.status, 200);

    const today = shanghaiDay();
    const skippedRow = ctx.db
      .prepare(
        `SELECT m.id AS media_id FROM userdata.user_states u
         JOIN media_items m ON m.tmdb_id = u.tmdb_id AND m.media_type = u.media_type
         WHERE u.user_id = ? AND u.status = 'skipped' LIMIT 1`
      )
      .get(userId) as { media_id: number };
    assert.ok(skippedRow, 'demo seed should include 1 skipped item');

    // 1. Same-day determinism
    const h1 = (await (await ctx.app.request(`/api/home?day=${today}`, { headers: authHeaders(cookie) })).json()) as HomePayload;
    const h2 = (await (await ctx.app.request(`/api/home?day=${today}`, { headers: authHeaders(cookie) })).json()) as HomePayload;
    assert.equal(h1.curatedDay, today);
    assert.equal(h1.isCustomSeed, false);
    assert.equal(h1.seed, today);
    assert.deepEqual(h1.genreCovers, {});

    assert.deepEqual(h1.hero.map((i) => i.id), h2.hero.map((i) => i.id));
    assert.deepEqual(h1.trending.map((i) => i.id), h2.trending.map((i) => i.id));
    assert.equal(h1.tonightInitial?.media.id, h2.tonightInitial?.media.id);
    assert.deepEqual(h1.top10.map((i) => i.id), h2.top10.map((i) => i.id));
    assert.deepEqual(h1.trailerLounge.map((i) => i.media.id), h2.trailerLounge.map((i) => i.media.id));
    assert.deepEqual(h1.archaeology.items.map((i) => i.id), h2.archaeology.items.map((i) => i.id));

    // 2. Custom seed reshuffling & 32-char truncation
    const sA = (await (await ctx.app.request(`/api/home?day=${today}&seed=shuffle-a`)).json()) as HomePayload;
    const sB = (await (await ctx.app.request(`/api/home?day=${today}&seed=shuffle-b`)).json()) as HomePayload;
    const sC = (await (await ctx.app.request(`/api/home?day=${today}&seed=shuffle-c`)).json()) as HomePayload;
    assert.equal(sA.isCustomSeed, true);
    assert.equal(sA.seed, 'shuffle-a');
    const changed =
      JSON.stringify(sA.trending.map((i) => i.id)) !== JSON.stringify(sB.trending.map((i) => i.id)) ||
      JSON.stringify(sA.trending.map((i) => i.id)) !== JSON.stringify(sC.trending.map((i) => i.id)) ||
      JSON.stringify(sA.hero.map((i) => i.id)) !== JSON.stringify(sB.hero.map((i) => i.id));
    assert.equal(changed, true, 'custom seeds should reshuffle curation');

    const longSeed = 'x'.repeat(50);
    const sLong = (await (await ctx.app.request(`/api/home?day=${today}&seed=${longSeed}`)).json()) as HomePayload;
    assert.equal(sLong.isCustomSeed, true);
    assert.equal(sLong.seed.length, 32);

    // 3. Cross-day boundary validation
    const utcMinus1 = utcOffsetDay(-1);
    const utcPlus1 = utcOffsetDay(1);
    const rM1 = (await (await ctx.app.request(`/api/home?day=${utcMinus1}`)).json()) as HomePayload;
    const rP1 = (await (await ctx.app.request(`/api/home?day=${utcPlus1}`)).json()) as HomePayload;
    assert.equal(rM1.curatedDay, utcMinus1);
    assert.equal(rP1.curatedDay, utcPlus1);

    for (const bad of ['2020-01-01', '2099-12-31', '2026-02-30', 'bad-date']) {
      const rBad = (await (await ctx.app.request(`/api/home?day=${encodeURIComponent(bad)}`)).json()) as HomePayload;
      assert.equal(rBad.curatedDay, today, `expected fallback for invalid/out-of-range day=${bad}`);
    }

    // 4. Cold-start guard & Hero 5 seats
    assert.equal(h1.hero.length, 5);
    assert.equal(hasUniqueIds(h1.hero.map((i) => i.id)), true);
    assert.equal(h1.hero.some((i) => i.slotKey === 'fresh_arrival'), false, 'cold start must suppress fresh_arrival');
    assert.equal(h1.hero[4].slotKey, 'watchlist_radar');

    // 5. Small-library archaeology fallback
    assert.equal(h1.archaeology.themeKey, 'classic_archive');
    assert.equal(h1.archaeology.catalogUrl, '/catalog?section=archaeology&sort=rating');
    assert.ok(h1.archaeology.items.length > 0);
    assert.ok(h1.archaeology.items.every((i) => i.releaseYear == null || i.releaseYear <= 2023));

    // 6. Soft-dedup backfill, no skipped, no /media/yt/*
    assert.equal(h1.trending.length, 12);
    assert.equal(h1.top10.length, 10);
    assert.equal(h1.trailerLounge.length, 5);
    assert.equal(hasUniqueIds(h1.trending.map((i) => i.id)), true);
    assert.equal(hasUniqueIds(h1.top10.map((i) => i.id)), true);
    assert.equal(hasUniqueIds(h1.trailerLounge.map((i) => i.media.id)), true);
    assert.equal(hasUniqueIds(h1.archaeology.items.map((i) => i.id)), true);

    const allReturnedIds = [
      ...h1.hero.map((i) => i.id),
      ...h1.trending.map((i) => i.id),
      ...(h1.tonightInitial ? [h1.tonightInitial.media.id] : []),
      ...h1.top10.map((i) => i.id),
      ...h1.trailerLounge.map((i) => i.media.id),
      ...h1.archaeology.items.map((i) => i.id),
    ];
    assert.equal(allReturnedIds.includes(skippedRow.media_id), false, 'skipped item must not appear');

    for (const tr of h1.trailerLounge) {
      assert.ok(tr.media.backdropUrl && !tr.media.backdropUrl.includes('/media/yt/'));
      assert.ok(tr.youtubeKey.length > 0);
    }

    // 7. GET /api/home/tonight moods, credits, no-repeat 5x & watchlist pool reset
    const pickedAll: number[] = [];
    let lastMoods: string[] = [];
    for (let i = 0; i < 5; i++) {
      const qs = new URLSearchParams({ mood: 'all', day: today });
      if (pickedAll.length > 0) qs.set('exclude', pickedAll.join(','));
      const res = (await (await ctx.app.request(`/api/home/tonight?${qs.toString()}`, { headers: authHeaders(cookie) })).json()) as TonightPickResponse;
      lastMoods = res.availableMoods;
      assert.ok(res.item, `expected pick on draw ${i + 1}`);
      assert.ok(res.item.credits.length <= 3);
      assert.equal(pickedAll.includes(res.item.media.id), false, 'should not repeat within 5 draws');
      pickedAll.push(res.item.media.id);
    }
    assert.deepEqual(
      [...lastMoods].sort(),
      ['all', 'hidden_gem', 'masterpiece', 'quick', 'recent', 'watchlist'].sort()
    );

    // Exhaust watchlist (3 items) and draw 4th: should reset without immediately repeating the 3rd
    const wlPicked: number[] = [];
    for (let i = 0; i < 3; i++) {
      const qs = new URLSearchParams({ mood: 'watchlist', day: today });
      if (wlPicked.length > 0) qs.set('exclude', wlPicked.join(','));
      const res = (await (await ctx.app.request(`/api/home/tonight?${qs.toString()}`, { headers: authHeaders(cookie) })).json()) as TonightPickResponse;
      assert.ok(res.item);
      assert.equal(wlPicked.includes(res.item.media.id), false);
      wlPicked.push(res.item.media.id);
    }
    const wlReset = (await (
      await ctx.app.request(`/api/home/tonight?mood=watchlist&day=${today}&exclude=${wlPicked.join(',')}`, { headers: authHeaders(cookie) })
    ).json()) as TonightPickResponse;
    assert.ok(wlReset.item);
    assert.notEqual(wlReset.item.media.id, wlPicked[wlPicked.length - 1], 'reset must avoid immediately previous pick');

    // 8. GET /api/lists/random with exclude
    const randPicked: number[] = [];
    for (let i = 0; i < 3; i++) {
      const qs = new URLSearchParams({ status: 'watchlist' });
      if (randPicked.length > 0) qs.set('exclude', randPicked.join(','));
      const res = (await (await ctx.app.request(`/api/lists/random?${qs.toString()}`, { headers: authHeaders(cookie) })).json()) as { item: { id: number } | null };
      assert.ok(res.item);
      assert.equal(randPicked.includes(res.item.id), false);
      randPicked.push(res.item.id);
    }
    const randReset = (await (
      await ctx.app.request(`/api/lists/random?status=watchlist&exclude=${randPicked.join(',')}`, { headers: authHeaders(cookie) })
    ).json()) as { item: { id: number } | null };
    assert.ok(randReset.item);
    assert.notEqual(randReset.item.id, randPicked[randPicked.length - 1]);
  });

  it('adapts Hero seat 5 and hides watchlist mood in readOnly mode', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-home-ro-'));
    tempDirs.push(dir);
    const writer = createCineboxApp({ dataDir: dir });
    const { cookie: wCookie } = await setupAdminSession(writer);
    const seedRes = await writer.app.request('/api/admin/seed-demo', {
      method: 'POST',
      headers: authHeaders(wCookie),
    });
    assert.equal(seedRes.status, 200);
    writer.db.close();

    const reader = createCineboxApp({ dataDir: dir, readOnly: true });
    openApps.push(reader);

    const homeRes = await reader.app.request('/api/home');
    assert.equal(homeRes.status, 200);
    const home = (await homeRes.json()) as HomePayload;
    assert.equal(home.hero.length, 5);
    assert.equal(home.hero[4].slotKey, 'editors_pick');

    const tonightAll = (await (await reader.app.request('/api/home/tonight?mood=all')).json()) as TonightPickResponse;
    assert.equal(tonightAll.availableMoods.includes('watchlist'), false);

    const tonightWl = (await (await reader.app.request('/api/home/tonight?mood=watchlist')).json()) as TonightPickResponse;
    assert.equal(tonightWl.item, null);
    assert.equal(tonightWl.availableMoods.includes('watchlist'), false);
  });

  it('supports fresh_arrival, full soft dedup, and rotating compliant archaeology themes on a large library', async () => {
    const { ctx } = createTempApp();
    const today = shanghaiDay();
    const currentYear = Number(today.slice(0, 4));
    const currentMonth = today.slice(5, 7);

    const insertMedia = ctx.db.prepare(
      `INSERT INTO media_items (
         tmdb_id, media_type, title_zh, title_original, original_language,
         release_year, release_date, runtime_minutes, origin_country,
         tagline_zh, overview_zh, rating_tmdb, rating_imdb, effective_rating,
         vote_count, popularity, backdrop_path, poster_path,
         is_hero_candidate, source_tag, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertGenre = ctx.db.prepare(`INSERT OR IGNORE INTO media_genres (media_id, genre_key) VALUES (?, ?)`);
    const insertVideo = ctx.db.prepare(
      `INSERT INTO media_videos (media_id, youtube_key, title, video_type, language) VALUES (?, ?, ?, 'Trailer', ?)`
    );

    const specs = [
      // Pre-1990 (8)
      ...Array.from({ length: 8 }, (_, i) => ({
        year: 1978 + i, country: 'US', lang: 'en', type: 'movie' as const, votes: 400 + i * 20, rating: 8.1 + (i % 4) * 0.1, tag: 'archaeology',
      })),
      // 1990s (8)
      ...Array.from({ length: 8 }, (_, i) => ({
        year: 1991 + i, country: i % 2 === 0 ? 'CN' : 'HK', lang: 'zh', type: 'movie' as const, votes: 300 + i * 30, rating: 8.2 + (i % 3) * 0.1, tag: 'archaeology',
      })),
      // 2000s (8)
      ...Array.from({ length: 8 }, (_, i) => ({
        year: 2001 + i, country: 'JP', lang: 'ja', type: 'movie' as const, votes: 250 + i * 25, rating: 8.0 + (i % 4) * 0.1, tag: 'archaeology',
      })),
      // KR classics <= 2023 (8)
      ...Array.from({ length: 8 }, (_, i) => ({
        year: 2012 + i, country: 'KR', lang: 'ko', type: 'movie' as const, votes: 180 + i * 20, rating: 7.9 + (i % 5) * 0.1, tag: 'archaeology',
      })),
      // Recent movies (12)
      ...Array.from({ length: 12 }, (_, i) => ({
        year: currentYear - (i % 2), country: i % 3 === 0 ? 'FR' : 'US', lang: i % 3 === 0 ? 'fr' : 'en', type: 'movie' as const, votes: 500 + i * 50, rating: 7.5 + (i % 6) * 0.2, tag: 'trending',
      })),
      // Recent TV shows (9)
      ...Array.from({ length: 9 }, (_, i) => ({
        year: currentYear - (i % 3), country: i % 2 === 0 ? 'GB' : 'US', lang: 'en', type: 'tv' as const, votes: 400 + i * 40, rating: 7.8 + (i % 5) * 0.15, tag: 'trending',
      })),
    ];

    // Insert 53 backdated items (created 30 days ago)
    const oldDateSql = new Date(Date.now() - 30 * 86_400_000).toISOString().replace('T', ' ').slice(0, 19);
    specs.forEach((s, idx) => {
      const month = idx < 10 ? currentMonth : String((idx % 12) + 1).padStart(2, '0');
      const res = insertMedia.run(
        800001 + idx,
        s.type,
        `测试影片 ${idx + 1}`,
        `Synthetic Title ${idx + 1}`,
        s.lang,
        s.year,
        `${s.year}-${month}-15`,
        s.type === 'movie' ? 110 : 45,
        s.country,
        `测试引语 ${idx + 1}`,
        `这是一部用于验证首页策展引擎的大库合成样本影片编号 ${idx + 1}。`,
        s.rating,
        s.rating,
        s.rating,
        s.votes,
        50 + (53 - idx),
        `backdrop/synth_${idx}.webp`,
        `poster/synth_${idx}.webp`,
        1,
        s.tag,
        oldDateSql
      );
      const id = Number(res.lastInsertRowid);
      insertGenre.run(id, idx % 2 === 0 ? 'drama' : 'scifi');
      insertVideo.run(id, `ytkey${String(idx).padStart(5, '0')}`, `Official Trailer ${idx + 1}`, s.lang === 'zh' ? 'zh-CN' : 'en');
    });

    // Insert 2 brand-new items created right now
    const nowSql = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const freshIds: number[] = [];
    for (let i = 0; i < 2; i++) {
      const res = insertMedia.run(
        810001 + i,
        'movie',
        `新入库影片 ${i + 1}`,
        `Fresh Arrival ${i + 1}`,
        'en',
        currentYear,
        `${currentYear}-${currentMonth}-01`,
        118,
        'US',
        `新片引语 ${i + 1}`,
        `这是最近刚入库的测试电影样本 ${i + 1}，用于校验冷启动守卫。`,
        8.6,
        8.6,
        8.6,
        1200,
        99,
        `backdrop/fresh_${i}.webp`,
        `poster/fresh_${i}.webp`,
        1,
        'trending',
        nowSql
      );
      const id = Number(res.lastInsertRowid);
      freshIds.push(id);
      insertGenre.run(id, 'scifi');
      insertVideo.run(id, `freshyt000${i}`, `Fresh Trailer ${i + 1}`, 'en');
    }

    const homeRes = await ctx.app.request(`/api/home?day=${today}`);
    assert.equal(homeRes.status, 200);
    const home = (await homeRes.json()) as HomePayload;

    assert.equal(home.stats.totalItems, 55);
    assert.equal(home.hero.length, 5);
    assert.equal(home.hero[4].slotKey, 'fresh_arrival');
    assert.equal(freshIds.includes(home.hero[4].id), true, 'fresh_arrival should pick one of the 2 new rows');

    // Soft dedup keeps Hero IDs out of downstream sections on a 55-item library
    const heroSet = new Set(home.hero.map((i) => i.id));
    for (const id of home.trending.map((i) => i.id)) {
      assert.equal(heroSet.has(id), false, 'trending should avoid hero items when pool is large');
    }
    if (home.tonightInitial) {
      assert.equal(heroSet.has(home.tonightInitial.media.id), false, 'tonightInitial should avoid hero items');
    }
    for (const tr of home.trailerLounge) {
      assert.equal(heroSet.has(tr.media.id), false, 'trailerLounge should avoid hero items');
    }
    for (const a of home.archaeology.items) {
      assert.equal(heroSet.has(a.id), false, 'archaeology should avoid hero items');
    }

    // Rotating compliant archaeology theme
    assert.notEqual(home.archaeology.themeKey, 'classic_archive');
    assert.ok(home.archaeology.items.length >= 6);
    if (home.archaeology.catalogUrl) {
      const qs = home.archaeology.catalogUrl.split('?')[1] || '';
      const catRes = await ctx.app.request(`/api/catalog?${qs}`);
      assert.equal(catRes.status, 200);
      const cat = (await catRes.json()) as { total: number };
      assert.ok(cat.total > 0, `catalogUrl ${home.archaeology.catalogUrl} should return items`);
    }
  });

  it('excludes upcoming unreleased titles from /api/home/tonight and /api/lists/random', async () => {
    const { ctx } = createTempApp();
    const today = shanghaiDay();
    const futureYear = Number(today.slice(0, 4)) + 1;
    const futureDate = `${futureYear}-04-28`;

    const res = ctx.db
      .prepare(
        `INSERT INTO media_items (
          tmdb_id, media_type, title_zh, title_original, release_year, release_date,
          runtime_minutes, rating_tmdb, effective_rating, vote_count, popularity, backdrop_path, poster_path
        ) VALUES (777001, 'movie', '未上映测试片', 'Upcoming Test', ?, ?, 110, 9.5, 9.5, 500, 999, 'backdrop/u.webp', 'poster/u.webp')`
      )
      .run(futureYear, futureDate);
    const upcomingId = Number(res.lastInsertRowid);
    const { cookie, userId } = await setupAdminSession(ctx);
    ctx.db
      .prepare(
        `INSERT INTO userdata.user_states (user_id, tmdb_id, media_type, status) VALUES (?, 777001, 'movie', 'watchlist')`
      )
      .run(userId);

    const tonightAll = (await (await ctx.app.request(`/api/home/tonight?mood=all&day=${today}`, { headers: authHeaders(cookie) })).json()) as TonightPickResponse;
    assert.equal(tonightAll.item, null);
    assert.deepEqual(tonightAll.availableMoods, []);

    const tonightWl = (await (await ctx.app.request(`/api/home/tonight?mood=watchlist&day=${today}`, { headers: authHeaders(cookie) })).json()) as TonightPickResponse;
    assert.equal(tonightWl.item, null);

    const listRand = (await (await ctx.app.request('/api/lists/random?status=watchlist', { headers: authHeaders(cookie) })).json()) as { item: { id: number } | null };
    assert.equal(listRand.item, null);
  });

  it('builds anti-bias multi-dimension Top 10 boards and caps catalog top_rated at 100 matching order', async () => {
    const { ctx } = createTempApp();
    const today = shanghaiDay();
    const currentYear = Number(today.slice(0, 4));
    const insert = ctx.db.prepare(
      `INSERT INTO media_items (
         tmdb_id, media_type, title_zh, title_original, release_year, release_date,
         rating_tmdb, effective_rating, vote_count, popularity, backdrop_path, poster_path
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'backdrop/t.webp', 'poster/t.webp')`
    );

    // 70 high-vote classic movies
    for (let i = 0; i < 70; i++) {
      insert.run(
        600001 + i,
        'movie',
        `经典电影 ${i + 1}`,
        `Classic Movie ${i + 1}`,
        1990 + (i % 25),
        `${1990 + (i % 25)}-05-01`,
        Number((8.0 + (i % 8) * 0.1).toFixed(1)),
        Number((8.0 + (i % 8) * 0.1).toFixed(1)),
        10000 + i * 200,
        50 + i
      );
    }
    // 45 high-vote TV shows
    for (let i = 0; i < 45; i++) {
      insert.run(
        610001 + i,
        'tv',
        `经典剧集 ${i + 1}`,
        `Classic TV ${i + 1}`,
        2010 + (i % 12),
        `${2010 + (i % 12)}-06-01`,
        Number((8.1 + (i % 7) * 0.1).toFixed(1)),
        Number((8.1 + (i % 7) * 0.1).toFixed(1)),
        6000 + i * 150,
        40 + i
      );
    }
    // 15 recent movies (released within last 2 years, strictly in the past year-round)
    for (let i = 0; i < 15; i++) {
      insert.run(
        620001 + i,
        'movie',
        `近期佳作 ${i + 1}`,
        `Recent Hit ${i + 1}`,
        currentYear - 1 - (i % 2),
        `${currentYear - 1 - (i % 2)}-06-15`,
        Number((7.9 + (i % 9) * 0.1).toFixed(1)),
        Number((7.9 + (i % 9) * 0.1).toFixed(1)),
        2000 + i * 150,
        80 + i
      );
    }
    // 1 low-vote fan-hyped 9.8 movie that MUST NOT dominate Top 10
    const hypeRes = insert.run(
      699999,
      'movie',
      '小样本虚高片',
      'Low Vote Hype',
      currentYear,
      today,
      9.8,
      9.8,
      54,
      999
    );
    const hypeId = Number(hypeRes.lastInsertRowid);

    const home = (await (await ctx.app.request(`/api/home?day=${today}`)).json()) as HomePayload;
    assert.equal(home.top10Boards.all_time.length, 10);
    assert.equal(home.top10Boards.movie.length, 10);
    assert.equal(home.top10Boards.tv.length, 10);
    assert.equal(home.top10Boards.recent.length, 10);

    // Every item in movie/tv boards has correct mediaType
    assert.ok(home.top10Boards.movie.every((m) => m.mediaType === 'movie'));
    assert.ok(home.top10Boards.tv.every((m) => m.mediaType === 'tv'));
    // Low-vote fan-hyped movie excluded from all boards
    assert.equal(home.top10Boards.all_time.some((m) => m.id === hypeId), false);
    assert.equal(home.top10Boards.movie.some((m) => m.id === hypeId), false);
    assert.equal(home.top10Boards.recent.some((m) => m.id === hypeId), false);

    // Catalog top_rated caps at 100 and matches Home top10 order
    const catAll = (await (
      await ctx.app.request('/api/catalog?section=top_rated&sort=rating&limit=20')
    ).json()) as { total: number; items: { id: number }[] };
    assert.equal(catAll.total, 100);
    assert.deepEqual(
      catAll.items.slice(0, 10).map((i) => i.id),
      home.top10Boards.all_time.map((i) => i.id)
    );

    // Catalog count endpoint also caps at 100
    const countAll = (await (await ctx.app.request('/api/catalog/count?section=top_rated')).json()) as {
      count: number;
    };
    assert.equal(countAll.count, 100);

    // Recent scope matches Home recent board order
    const catRecent = (await (
      await ctx.app.request('/api/catalog?section=top_rated&topScope=recent&sort=rating&limit=20')
    ).json()) as { total: number; items: { id: number }[] };
    assert.deepEqual(
      catRecent.items.slice(0, 10).map((i) => i.id),
      home.top10Boards.recent.map((i) => i.id)
    );
  });
});
