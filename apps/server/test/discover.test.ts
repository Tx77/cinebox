import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DiscoverCollectionDetail, DiscoverPayload } from '@cinebox/shared';
import { createCineboxApp } from '../src/app.js';
import { authHeaders, setupAdminSession } from './helpers.js';

const BANNED_AI_TERMS = [
  '群雄逐鹿',
  '百年回响',
  '视听盛宴',
  '震撼人心',
  '沉浸式体验',
  '光影交织',
  '打破边界',
  '灵魂共鸣',
  '莱卡环刻表盘',
  '光轨巡礼',
];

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

function seedRichFixture(ctx: ReturnType<typeof createCineboxApp>, curatedDay: string, userId = 1): void {
  const db = ctx.db;
  const currentYear = Number(curatedDay.slice(0, 4));
  const currentMonth = curatedDay.slice(5, 7);

  const insertMedia = db.prepare(`
    INSERT INTO media_items (
      tmdb_id, media_type, title_zh, title_original, release_year, release_date,
      runtime_minutes, origin_country, source_tag, rating_tmdb, rating_imdb, effective_rating,
      vote_count, popularity, backdrop_path, poster_path, blurhash, dominant_color, studios_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertGenre = db.prepare(`INSERT OR IGNORE INTO media_genres (media_id, genre_key) VALUES (?, ?)`);
  const insertPerson = db.prepare(`
    INSERT INTO people (tmdb_person_id, name_zh, name_original, profile_path, biography, known_for_role)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertCredit = db.prepare(`
    INSERT OR IGNORE INTO media_credits (media_id, person_id, role_type, character_name, display_order)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertState = db.prepare(`
    INSERT OR REPLACE INTO userdata.user_states (user_id, tmdb_id, media_type, status)
    SELECT ?, tmdb_id, media_type, ? FROM media_items WHERE id = ?
  `);
  const insertCeremony = db.prepare(`
    INSERT OR IGNORE INTO award_ceremonies (award_body, ceremony_number, ceremony_year, status, synced_at)
    VALUES (?, ?, ?, 'finalized', datetime('now'))
  `);
  const insertAward = db.prepare(`
    INSERT OR IGNORE INTO media_awards (
      award_body, ceremony_year, ceremony_number, category_key, category_name_zh, category_group,
      is_winner, tmdb_id, media_type, film_title_zh, film_title_en, dedupe_key, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `);

  const countries = ['US', 'CN', 'HK', 'TW', 'JP', 'FR', 'DE', 'GB', 'SE'];
  const genresPool = ['scifi', 'crime', 'animation', 'documentary', 'drama', 'thriller'];

  const mediaIds: number[] = [];
  for (let i = 1; i <= 72; i++) {
    const isTv = i % 4 === 0;
    const mediaType: 'movie' | 'tv' = isTv ? 'tv' : 'movie';
    const year =
      i <= 6
        ? 1982 + i
        : i <= 18
          ? 1990 + (i % 10)
          : i <= 32
            ? 2000 + (i % 10)
            : i <= 48
              ? 2010 + (i % 10)
              : i <= 60
                ? 2020 + (i % 4)
                : 2024 + (i % 2);
    // Ensure plenty of anniversary titles in the current month with age >= 5
    const isAnniv = i >= 1 && i <= 12;
    const month = isAnniv ? currentMonth : String((i % 12) + 1).padStart(2, '0');
    const releaseDate = `${year}-${month}-15`;
    // Craft vote counts spanning P40 nicely; items 13..20 are hidden gems (<=600, >=20, rating >= 7.8, not trending)
    const isHiddenGem = i >= 13 && i <= 20;
    const voteCount = isHiddenGem ? 120 + i * 5 : i <= 40 ? 250 + i * 20 : 1200 + i * 50;
    const rating = isHiddenGem ? 8.1 : Number((7.2 + ((i * 7) % 20) * 0.1).toFixed(1));
    const sourceTag = i % 9 === 0 ? 'trending' : 'top';
    const runtime = isTv ? 50 : i % 5 === 0 ? 92 : i % 7 === 0 ? 162 : 118;

    let studios: string[];
    if (i <= 5) studios = ['Apple TV'];
    else if (i <= 9) studios = ['Apple TV+', 'Apple TV']; // both names on same title should dedup
    else if (i <= 16) studios = ['A24'];
    else if (i <= 24) studios = ['HBO'];
    else if (i <= 32) studios = ['Studio Ghibli'];
    else if (i <= 40) studios = ['Syncopy'];
    else if (i <= 48) studios = ['Pixar'];
    else if (i <= 56) studios = ['Netflix'];
    else if (i <= 64) studios = ['Searchlight Pictures'];
    else studios = ['Warner Bros. Pictures'];

    // Intentional colliding tmdb_id = 555 on movie (i=1) and tv (i=4)
    const tmdbId = i === 1 ? 555 : i === 4 ? 555 : 2000 + i;
    const res = insertMedia.run(
      tmdbId,
      mediaType,
      `片名${i}`,
      `Title ${i}`,
      year,
      releaseDate,
      runtime,
      countries[i % countries.length],
      sourceTag,
      rating,
      rating,
      rating,
      voteCount,
      100 - i * 0.5,
      `backdrop/fixture_${i}.webp`,
      `poster/fixture_${i}.webp`,
      null,
      '#1e293b',
      JSON.stringify(studios)
    );
    const mediaId = Number(res.lastInsertRowid);
    mediaIds.push(mediaId);

    insertGenre.run(mediaId, genresPool[i % genresPool.length]);
    insertGenre.run(mediaId, 'drama');

    if (i <= 10 || i === 13 || i === 14) {
      insertState.run(userId, 'watched', mediaId);
    }
  }

  // Create 8 directors and 8 top-billed actors + 1 low-billed actor (display_order=6)
  const dirIds: number[] = [];
  const actIds: number[] = [];
  for (let k = 1; k <= 8; k++) {
    const dRes = insertPerson.run(
      5000 + k,
      `导演${k}`,
      `Director ${k}`,
      `profile/d_${k}.webp`,
      `代表作横跨多年，叙事克制清晰。`,
      'Directing'
    );
    dirIds.push(Number(dRes.lastInsertRowid));

    const aRes = insertPerson.run(
      6000 + k,
      `演员${k}`,
      `Actor ${k}`,
      `profile/a_${k}.webp`,
      null,
      'Acting'
    );
    actIds.push(Number(aRes.lastInsertRowid));
  }
  const extraActorId = Number(
    insertPerson.run(6999, '配角', 'Support Cast', `profile/a_extra.webp`, null, 'Acting').lastInsertRowid
  );

  // Pair each director k with actor k on 3 films (and director 1 with actor 2 on 2 films to test soft dedup!)
  for (let k = 0; k < 8; k++) {
    for (let j = 0; j < 3; j++) {
      const mId = mediaIds[(k * 3 + j) % mediaIds.length];
      insertCredit.run(mId, dirIds[k], 'director', null, 0);
      insertCredit.run(mId, actIds[k], 'cast', `角色${j}`, 1);
      // Display order > 5 should be ignored for duos
      insertCredit.run(mId, extraActorId, 'cast', '龙套', 6);
    }
  }
  // Self-credit (director acting in own film) must NOT appear as a duo
  insertCredit.run(mediaIds[0], dirIds[0], 'cast', '客串', 0);
  // Secondary collaboration for director 0 × actor 1 (3 films, testing soft dedup)
  insertCredit.run(mediaIds[40], dirIds[0], 'director', null, 0);
  insertCredit.run(mediaIds[40], actIds[1], 'cast', '主角', 0);
  insertCredit.run(mediaIds[41], dirIds[0], 'director', null, 0);
  insertCredit.run(mediaIds[41], actIds[1], 'cast', '主角', 0);
  insertCredit.run(mediaIds[42], dirIds[0], 'director', null, 0);
  insertCredit.run(mediaIds[42], actIds[1], 'cast', '主角', 0);

  // Awards: include colliding tmdb_id = 555 (movie vs tv)
  const y = Math.max(2020, currentYear - 1);
  insertCeremony.run('oscars', 97, y);
  insertCeremony.run('golden_globes', 82, y);
  insertCeremony.run('emmys', 77, y);

  // Movie i=1 (tmdb_id=555, movie) wins Oscar + Globe
  insertAward.run('oscars', y, 97, 'best_picture', '最佳影片', 'top', 1, 555, 'movie', '片名1', 'Title 1', 'm555-o');
  insertAward.run('golden_globes', y, 82, 'best_motion_picture_drama', '剧情类最佳影片', 'top', 1, 555, 'movie', '片名1', 'Title 1', 'm555-g');
  // TV i=4 (tmdb_id=555, tv) wins Emmy ONLY — MUST NOT leak into oscar-globe or emmy-globe!
  insertAward.run('emmys', y, 77, 'best_drama_series', '剧情类最佳剧集', 'top', 1, 555, 'tv', '片名4', 'Title 4', 't555-e');

  // Add 3 more Oscar+Globe movies (i=2,3,5)
  for (const idx of [2, 3, 5]) {
    const tId = 2000 + idx;
    insertAward.run('oscars', y, 97, 'best_director', '最佳导演', 'acting_directing', 1, tId, 'movie', `片名${idx}`, `Title ${idx}`, `m${tId}-o`);
    insertAward.run('golden_globes', y, 82, 'best_director', '最佳导演', 'acting_directing', 1, tId, 'movie', `片名${idx}`, `Title ${idx}`, `m${tId}-g`);
  }

  // Add 3 Emmy+Globe TV series (i=8,12,16)
  for (const idx of [8, 12, 16]) {
    const tId = 2000 + idx;
    insertAward.run('emmys', y, 77, 'best_drama_series', '剧情类最佳剧集', 'top', 1, tId, 'tv', `片名${idx}`, `Title ${idx}`, `t${tId}-e`);
    insertAward.run('golden_globes', y, 82, 'best_tv_drama', '剧情类最佳剧集', 'top', 1, tId, 'tv', `片名${idx}`, `Title ${idx}`, `t${tId}-g`);
  }

  // Add 3 uncrowned nominees (>=3 nominations, 0 wins)
  for (const idx of [21, 22, 23]) {
    const tId = 2000 + idx;
    for (const cat of ['best_picture', 'best_director', 'best_actor']) {
      insertAward.run('oscars', y, 97, cat, cat, 'top', 0, tId, 'movie', `片名${idx}`, `Title ${idx}`, `n${tId}-${cat}`);
    }
  }
}

describe('Discover Dynamic Curation Engine (A1)', () => {
  const tempDirs: string[] = [];
  const openApps: ReturnType<typeof createCineboxApp>[] = [];

  function createTempApp(opts: { dataDir?: string; readOnly?: boolean } = {}) {
    let dir = opts.dataDir;
    if (!dir) {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-discover-test-'));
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

  it('creates idx_credits_role_media idempotently', () => {
    const { ctx } = createTempApp();
    const row = ctx.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_credits_role_media'`)
      .get() as { name: string } | undefined;
    assert.equal(row?.name, 'idx_credits_role_media');
  });

  it('handles an empty library gracefully', async () => {
    const { ctx } = createTempApp();
    const res = await ctx.app.request('/api/discover');
    assert.equal(res.status, 200);
    const data = (await res.json()) as DiscoverPayload;
    assert.deepEqual(data.spotlights, []);
    assert.deepEqual(data.collections, []);
    assert.deepEqual(data.studios, []);
    assert.deepEqual(data.allStudios, []);
    assert.deepEqual(data.directors, []);
    assert.deepEqual(data.duos, []);
    assert.deepEqual(data.actors, []);
    assert.deepEqual(data.eras, []);
    assert.equal(data.stats.totalItems, 0);
  });

  it('curates large fixture deterministically with seed reshuffling, anti-collision, vibe backfill, duos soft dedup, studio merge, and readOnly gating', async () => {
    const today = shanghaiDay();
    const { ctx, dir } = createTempApp();
    const { cookie, userId } = await setupAdminSession(ctx);
    seedRichFixture(ctx, today, userId);

    // 1. Determinism
    const r1 = (await (await ctx.app.request(`/api/discover?day=${today}`, { headers: authHeaders(cookie) })).json()) as DiscoverPayload;
    const r2 = (await (await ctx.app.request(`/api/discover?day=${today}`, { headers: authHeaders(cookie) })).json()) as DiscoverPayload;
    assert.equal(r1.curatedDay, today);
    assert.equal(r1.seed, today);
    assert.equal(r1.isCustomSeed, false);
    assert.deepEqual(r1.spotlights.map((s) => s.id), r2.spotlights.map((s) => s.id));
    assert.deepEqual(r1.collections.map((c) => c.slug), r2.collections.map((c) => c.slug));
    assert.deepEqual(r1.duos.map((d) => d.id), r2.duos.map((d) => d.id));
    assert.deepEqual(r1.directors.map((d) => d.id), r2.directors.map((d) => d.id));

    // 2. Day validation & 32-char seed truncation
    const badDay = (await (await ctx.app.request(`/api/discover?day=${utcOffsetDay(5)}&seed=${'x'.repeat(50)}`)).json()) as DiscoverPayload;
    assert.equal(badDay.curatedDay, today);
    assert.equal(badDay.seed.length, 32);
    assert.equal(badDay.isCustomSeed, true);

    // 3. Seed reshuffling actually changes curated order across different seeds
    const seeds = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'];
    const payloads = await Promise.all(
      seeds.map(async (s) => (await (await ctx.app.request(`/api/discover?day=${today}&seed=${s}`)).json()) as DiscoverPayload)
    );
    const heroVariants = new Set(payloads.map((p) => p.spotlights.map((x) => x.id).join('|')));
    const bentoVariants = new Set(payloads.map((p) => p.collections.map((x) => x.slug).join('|')));
    assert.ok(heroVariants.size >= 2 || bentoVariants.size >= 2, 'seed should vary curated selection');

    // 3b. Passing ?exclude=<prev 3 spotlight ids> rotates ALL 3 spotlights cleanly
    const prevIds = r1.spotlights.map((s) => s.id);
    assert.equal(prevIds.length, 3);
    const shuffled = (await (
      await ctx.app.request(
        `/api/discover?day=${today}&seed=shuffle-next&exclude=${encodeURIComponent(prevIds.join(','))}`
      )
    ).json()) as DiscoverPayload;
    assert.equal(shuffled.spotlights.length, 3);
    const nextIds = shuffled.spotlights.map((s) => s.id);
    assert.equal(
      nextIds.filter((id) => prevIds.includes(id)).length,
      0,
      `expected all 3 spotlights to rotate, got prev=${prevIds.join(',')} next=${nextIds.join(',')}`
    );

    // 4. Apple TV merged into Apple TV+ with exact dedup count (9 items: 1..5 Apple TV, 6..9 both)
    assert.equal(r1.allStudios.some((s) => s.name === 'Apple TV'), false);
    const apple = r1.allStudios.find((s) => s.name === 'Apple TV+');
    assert.ok(apple, 'Apple TV+ should exist in allStudios');
    assert.equal(apple.count, 9);

    // 5. Bento has 5 slots (1 featured + 4 dynamic), empty vibe falls back cleanly to slice pool
    assert.equal(r1.collections.length, 5);
    assert.equal(r1.collections[0].isFeatured, true);
    assert.ok(r1.collections.some((c) => c.slug === 'hidden-gems'), 'hidden-gems should be curated');
    assert.ok(r1.collections.some((c) => c.slug === `anniversary-${today.slice(5, 7)}`), 'anniversary slot should be curated');
    assert.ok(
      r1.collections.some((c) => c.kind === 'slice'),
      'empty media_vibe_tags should backfill from slice pool'
    );

    // 6. Backdrop uniqueness across Hero + Bento + Studio Stage + Eras
    const allPrimaryBackdrops = [
      ...r1.spotlights.map((s) => s.backdropUrl),
      ...r1.collections.map((c) => c.backdropUrl),
      ...r1.studios.map((s) => s.backdropUrl),
      ...r1.eras.map((e) => e.backdropUrl),
    ].filter((u): u is string => Boolean(u));
    assert.equal(new Set(allPrimaryBackdrops).size, allPrimaryBackdrops.length, 'primary backdrops should not collide');

    // 7. Duos soft dedup + display_order <= 5 + no self-pair
    assert.ok(r1.duos.length >= 6, 'should curate 6 duos');
    const dirIdsSeen = new Set<number>();
    const actIdsSeen = new Set<number>();
    for (const duo of r1.duos) {
      assert.notEqual(duo.director.id, duo.actor.id, 'director cannot pair with self');
      assert.notEqual(duo.actor.nameOriginal, 'Support Cast', 'display_order > 5 must be excluded');
      dirIdsSeen.add(duo.director.id);
      actIdsSeen.add(duo.actor.id);
    }
    assert.equal(dirIdsSeen.size, r1.duos.length, 'soft dedup should keep 1 slot per director when pool suffices');
    assert.equal(actIdsSeen.size, r1.duos.length, 'soft dedup should keep 1 slot per actor when pool suffices');

    // 8. Non-readOnly returns watchedCount on collections & awardsShowcase
    assert.ok(r1.collections.every((c) => typeof c.watchedCount === 'number'));
    assert.ok((r1.awardsShowcase?.length ?? 0) === 3);
    assert.ok(r1.awardsShowcase?.every((a) => typeof a.watchedCount === 'number'));
    const oscarShowcase = r1.awardsShowcase!.find((a) => a.body === 'oscars')!;
    assert.ok((oscarShowcase.watchedCount ?? 0) >= 1);

    // 9. No banned AI phrases anywhere in serialized JSON
    const jsonText = JSON.stringify(r1);
    for (const term of BANNED_AI_TERMS) {
      assert.equal(jsonText.includes(term), false, `banned AI term found: ${term}`);
    }

    // 10. Populated media_vibe_tags switches away from empty fallback to real vibe-* cluster
    const insertVibe = ctx.db.prepare(`INSERT OR IGNORE INTO media_vibe_tags (media_id, tag) VALUES (?, ?)`);
    for (let id = 1; id <= 8; id++) {
      insertVibe.run(id, '冷峻夜色');
    }
    const withVibe = (await (await ctx.app.request(`/api/discover?day=${today}&seed=vibe-check`)).json()) as DiscoverPayload;
    assert.ok(
      withVibe.collections.some((c) => c.slug === 'vibe-冷峻夜色'),
      'populated media_vibe_tags with >= 6 items should surface vibe-* collection'
    );

    // 11. ReadOnly instance strictly omits watchedCount on collections & awardsShowcase
    const { ctx: roCtx } = createTempApp({ dataDir: dir, readOnly: true });
    const roData = (await (await roCtx.app.request(`/api/discover?day=${today}`)).json()) as DiscoverPayload;
    for (const col of roData.collections) {
      assert.equal('watchedCount' in col, false, 'readOnly mode must omit watchedCount on collections');
    }
    for (const aw of roData.awardsShowcase ?? []) {
      assert.equal('watchedCount' in aw, false, 'readOnly mode must omit watchedCount on awardsShowcase');
    }
  });

  it('supports demo small-library fallback cleanly without crashing', async () => {
    const { ctx } = createTempApp();
    const { cookie } = await setupAdminSession(ctx);
    const seedRes = await ctx.app.request('/api/admin/seed-demo', {
      method: 'POST',
      headers: authHeaders(cookie),
    });
    assert.equal(seedRes.status, 200);

    const res = await ctx.app.request('/api/discover');
    assert.equal(res.status, 200);
    const data = (await res.json()) as DiscoverPayload;
    assert.equal(data.stats.totalItems, 18);
    assert.ok(data.spotlights.length >= 1);
    assert.ok(data.collections.length >= 3);
    assert.ok(data.collections.some((c) => c.slug === 'hidden-gems'), 'demo small library should relax hidden gems threshold');
    assert.ok(data.studios.length >= 1);
    assert.ok(data.allStudios.length >= 1);
    assert.ok(data.eras.length >= 1);
    assert.ok(data.studios.every((s) => s.featuredWorks.length >= 1));
    assert.ok(data.eras.every((e) => e.featuredWorks.length >= 1));
  });

  it('resolves all 14 collection slug types matching homepage counts, default views, 404s, and readOnly gating (B1)', async () => {
    const today = shanghaiDay();
    const mm = today.slice(5, 7);
    const { ctx, dir } = createTempApp();
    const { cookie, userId } = await setupAdminSession(ctx);
    seedRichFixture(ctx, today, userId);

    // Seed vibe tag so vibe-* slug is also covered
    const insertVibe = ctx.db.prepare(`INSERT OR IGNORE INTO media_vibe_tags (media_id, tag) VALUES (?, ?)`);
    for (let id = 1; id <= 7; id++) {
      insertVibe.run(id, '冷峻夜色');
    }

    const overview = (await (await ctx.app.request(`/api/discover?day=${today}`, { headers: authHeaders(cookie) })).json()) as DiscoverPayload;
    assert.ok(overview.duos.length >= 1);
    const sampleDuo = overview.duos[0];

    // 1. Every collection card count on /api/discover MUST equal collection detail stats.totalCount
    for (const card of overview.collections) {
      const res = await ctx.app.request(`/api/discover/collections/${encodeURIComponent(card.slug)}?day=${today}`, { headers: authHeaders(cookie) });
      assert.equal(res.status, 200, `slug ${card.slug} should return 200`);
      const detail = (await res.json()) as DiscoverCollectionDetail;
      assert.equal(detail.stats.totalCount, card.count, `count mismatch for ${card.slug}`);
      assert.equal(detail.stats.watchedCount, card.watchedCount, `watchedCount mismatch for ${card.slug}`);
    }

    // 2. Verify all 14+ slug variants and exact defaultView contract
    const cases: { slug: string; expectedView: 'timeline' | 'wall'; minCount: number }[] = [
      { slug: 'hall-of-fame', expectedView: 'timeline', minCount: 1 },
      { slug: 'prestige-tv', expectedView: 'wall', minCount: 1 },
      { slug: 'hidden-gems', expectedView: 'wall', minCount: 1 },
      { slug: `anniversary-${mm}`, expectedView: 'timeline', minCount: 1 },
      { slug: `vibe-${encodeURIComponent('冷峻夜色')}`, expectedView: 'wall', minCount: 7 },
      { slug: 'genre-scifi', expectedView: 'wall', minCount: 1 },
      { slug: 'region-chinese', expectedView: 'wall', minCount: 1 },
      { slug: 'runtime-short', expectedView: 'wall', minCount: 1 },
      { slug: 'runtime-epic', expectedView: 'wall', minCount: 1 },
      { slug: 'era-2000s', expectedView: 'timeline', minCount: 1 },
      { slug: 'awards-crossover-oscar-globe', expectedView: 'wall', minCount: 4 },
      { slug: 'awards-crossover-emmy-globe', expectedView: 'wall', minCount: 3 },
      { slug: 'awards-acclaimed-nominees', expectedView: 'wall', minCount: 3 },
      { slug: sampleDuo.id, expectedView: 'timeline', minCount: 2 },
    ];

    for (const tc of cases) {
      const res = await ctx.app.request(`/api/discover/collections/${tc.slug}?day=${today}`, { headers: authHeaders(cookie) });
      assert.equal(res.status, 200, `expected 200 for ${tc.slug}`);
      const detail = (await res.json()) as DiscoverCollectionDetail;
      assert.equal(detail.defaultView, tc.expectedView, `wrong defaultView for ${tc.slug}`);
      assert.ok(detail.stats.totalCount >= tc.minCount, `expected >= ${tc.minCount} items for ${tc.slug}`);
      assert.ok(detail.items.length >= tc.minCount);
      assert.equal(typeof detail.stats.watchedCount, 'number');
      // Chronological order check on timeline views
      if (tc.expectedView === 'timeline') {
        const years = detail.items.map((x) => x.releaseYear ?? 9999);
        for (let i = 1; i < years.length; i++) {
          assert.ok(years[i] >= years[i - 1], `timeline ${tc.slug} should sort years ascending`);
        }
      }
      const txt = JSON.stringify(detail);
      for (const term of BANNED_AI_TERMS) {
        assert.equal(txt.includes(term), false, `banned AI term "${term}" found in ${tc.slug}`);
      }
    }

    // Check duo metadata attached
    const duoDetail = (await (
      await ctx.app.request(`/api/discover/collections/${sampleDuo.id}?day=${today}`)
    ).json()) as DiscoverCollectionDetail;
    assert.ok(duoDetail.duo);
    assert.equal(duoDetail.duo.director.id, sampleDuo.director.id);
    assert.equal(duoDetail.duo.actor.id, sampleDuo.actor.id);

    // 3. Verify 404 on invalid / unknown / empty-vibe / bad-month / nonexistent-duo slugs
    for (const bad of [
      'nonexistent-slug',
      'anniversary-13',
      'anniversary-00',
      'era-1800s',
      'vibe-does-not-exist',
      'duo-99999-88888',
      'duo-1-1',
    ]) {
      const res = await ctx.app.request(`/api/discover/collections/${bad}?day=${today}`);
      assert.equal(res.status, 404, `expected 404 for ${bad}`);
    }

    // 3b. Verify awardsByMediaId batch summary (strict tmdb_id + media_type match, wins only)
    const crossDetail = (await (
      await ctx.app.request(`/api/discover/collections/awards-crossover-oscar-globe?day=${today}`)
    ).json()) as DiscoverCollectionDetail;
    assert.ok(crossDetail.awardsByMediaId, 'awardsByMediaId should be present for winning items');
    const movie555 = crossDetail.items.find((x) => x.tmdbId === 555 && x.mediaType === 'movie');
    assert.ok(movie555, 'movie 555 should be in oscar-globe crossover');
    const m555Awards = crossDetail.awardsByMediaId![movie555.id] ?? [];
    assert.ok(m555Awards.some((a) => a.body === 'oscars' && a.isTopWinner));
    assert.ok(m555Awards.some((a) => a.body === 'golden_globes' && a.isTopWinner));
    assert.equal(m555Awards.some((a) => a.body === 'emmys'), false, 'tv 555 Emmy must not leak onto movie 555');
    // Uncrowned nominees (3 noms, 0 wins) must have NO entries in awardsByMediaId
    const nomineeDetail = (await (
      await ctx.app.request(`/api/discover/collections/awards-acclaimed-nominees?day=${today}`)
    ).json()) as DiscoverCollectionDetail;
    assert.equal(nomineeDetail.awardsByMediaId, undefined, 'uncrowned nominees must not emit won awardsByMediaId');

    // 4. ReadOnly strictly omits stats.watchedCount AND nulls userState on items
    const { ctx: roCtx } = createTempApp({ dataDir: dir, readOnly: true });
    const roRes = await roCtx.app.request(`/api/discover/collections/hall-of-fame?day=${today}`);
    assert.equal(roRes.status, 200);
    const roDetail = (await roRes.json()) as DiscoverCollectionDetail;
    assert.equal('watchedCount' in roDetail.stats, false, 'readOnly must omit stats.watchedCount');
    assert.ok(roDetail.items.every((item) => item.userState === null), 'readOnly must omit userState');
  });
});
