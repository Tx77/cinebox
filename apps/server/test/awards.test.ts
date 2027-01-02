import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createCineboxApp } from '../src/app.js';
import { runMigrations } from '../src/db/migrations.js';
import { buildAwardDedupeKey, getAwardSeedMinYear, importAwardSeed, importOscarsSeed, needsAwardSeedImport, upsertCeremonyAndAwards } from '../src/services/awards-seed.js';
import { pickBestEmmyTvCandidate } from '../src/services/awards-sync.js';
import { getTodayUtc } from '../src/services/quota.js';
import { authHeaders, setupAdminSession } from './helpers.js';

describe('Oscars 30-Year Archive & Sync Integration', () => {
  let tmpDir: string;
  let ctx: ReturnType<typeof createCineboxApp>;
  let adminCookie: string;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-awards-test-'));
    ctx = createCineboxApp({ dataDir: tmpDir });
    const admin = await setupAdminSession(ctx);
    adminCookie = admin.cookie;

    // Insert 2 mock media rows to test alignment by (tmdb_id, media_type) AND imdb_id fallback
    ctx.db
      .prepare(
        `INSERT INTO media_items (
           tmdb_id, media_type, imdb_id, title_zh, title_original, release_year,
           original_language, studios_json, rating_mc, rating_rt, rating_imdb, rating_douban,
           popularity, vote_count
         ) VALUES
         (1064213, 'movie', 'tt28607951', '阿诺拉', 'Anora', 2024, 'en', '["Neon","FilmNation"]', 91, 93, 7.8, 7.5, 95, 2500),
         (549509, 'movie', 'tt8999762', '粗野派', 'The Brutalist', 2024, 'en', '["A24","Focus Features"]', 90, 93, 7.9, 7.8, 82, 1800),
         (496243, 'movie', 'tt6751668', '寄生虫', '기생충', 2019, 'ko', '["Barunson E&A","NEON"]', 96, 99, 8.5, 8.8, 120, 18000)`
      )
      .run();

    // Insert Adrien Brody to verify person_tmdb_id alignment (tmdb_person_id = 3490)
    ctx.db
      .prepare(
        `INSERT INTO people (tmdb_person_id, name_zh, name_original, known_for_role)
         VALUES (3490, '阿德里安·布罗迪', 'Adrien Brody', 'Acting')`
      )
      .run();

    // Mark Anora watched for chronicle progress check
    ctx.db
      .prepare(`INSERT INTO userdata.user_states (user_id, tmdb_id, media_type, status) VALUES (?, 1064213, 'movie', 'watched')`)
      .run(admin.userId);
  });

  after(() => {
    ctx.db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('imports 1970-2026 seed idempotently and defeats SQLite NULL != NULL duplicates', async () => {
    const res1 = await ctx.app.request('/api/admin/awards/seed', {
      method: 'POST',
      headers: authHeaders(adminCookie),
    });
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as any;
    assert.equal(body1.ok, true);
    assert.equal(body1.ceremoniesUpserted, 57);
    assert.ok(body1.awardsInserted >= 4500);

    const count1 = (ctx.db.prepare(`SELECT COUNT(*) AS cnt FROM media_awards`).get() as { cnt: number }).cnt;

    // Re-import exact same seed -> zero extra rows
    const s2 = importOscarsSeed(ctx.db);
    const count2 = (ctx.db.prepare(`SELECT COUNT(*) AS cnt FROM media_awards`).get() as { cnt: number }).cnt;
    assert.equal(count2, count1);
    assert.equal(s2.awardsInserted, 0);

    // NULL tmdb_id duplicate test + imdb_id fallback alignment
    const customSummary1 = upsertCeremonyAndAwards(
      ctx.db,
      [{ awardBody: 'oscars', ceremonyNumber: 97, ceremonyYear: 2025, ceremonyDate: '2025-03-02', status: 'finalized' }],
      [
        {
          ceremonyYear: 2025,
          ceremonyNumber: 97,
          categoryKey: 'best_visual_effects',
          categoryNameZh: '最佳视觉效果',
          categoryGroup: 'craft',
          isWinner: false,
          tmdbId: null,
          mediaType: 'movie',
          imdbId: null,
          filmTitleZh: '无ID测试影片',
          filmTitleEn: 'No ID Test Film',
          personTmdbId: null,
          recipientName: null,
          characterOrNote: null,
        },
        {
          ceremonyYear: 2025,
          ceremonyNumber: 97,
          categoryKey: 'best_visual_effects',
          categoryNameZh: '最佳视觉效果',
          categoryGroup: 'craft',
          isWinner: true,
          tmdbId: null,
          mediaType: 'movie',
          imdbId: null,
          filmTitleZh: '无ID测试影片',
          filmTitleEn: 'No ID Test Film',
          personTmdbId: null,
          recipientName: null,
          characterOrNote: null,
        },
        {
          ceremonyYear: 2025,
          ceremonyNumber: 97,
          categoryKey: 'best_sound',
          categoryNameZh: '最佳音效',
          categoryGroup: 'craft',
          isWinner: false,
          tmdbId: null,
          mediaType: 'movie',
          imdbId: 'tt28607951', // Should align to Anora (1064213) via imdb_id!
          filmTitleZh: null,
          filmTitleEn: 'Anora',
          personTmdbId: null,
          recipientName: null,
          characterOrNote: null,
        },
      ]
    );
    assert.equal(customSummary1.alignedByImdb, 1);

    // Must have collapsed the 2 NULL tmdb_id rows into 1 winner row
    const nullRows = ctx.db
      .prepare(`SELECT is_winner FROM media_awards WHERE film_title_en = 'No ID Test Film'`)
      .all() as { is_winner: number }[];
    assert.equal(nullRows.length, 1);
    assert.equal(nullRows[0].is_winner, 1);

    // Clean up test synthetic rows so subsequent endpoint checks stay pristine
    ctx.db.prepare(`DELETE FROM media_awards WHERE film_title_en = 'No ID Test Film' OR (ceremony_year = 2025 AND category_key = 'best_sound' AND tmdb_id = 1064213)`).run();

    // Verify deterministic dedupe_key helper
    assert.equal(
      buildAwardDedupeKey({ tmdbId: 100, categoryKey: 'best_picture', categoryGroup: 'top', personTmdbId: 999 }),
      'tmdb:100'
    );
    assert.equal(
      buildAwardDedupeKey({ tmdbId: 100, categoryKey: 'best_actor', categoryGroup: 'acting_directing', personTmdbId: 999 }),
      'tmdb:100:p:999'
    );
  });

  it('serves all 4 read-only /api/awards/* endpoints with rich aggregations and person arcs', async () => {
    // 1. Ceremonies list
    const rList = await ctx.app.request('/api/awards/ceremonies?body=oscars');
    assert.equal(rList.status, 200);
    const listData = (await rList.json()) as any;
    assert.equal(listData.ceremonies.length, 57);
    assert.equal(listData.ceremonies[0].ceremonyYear, 2026);
    assert.equal(listData.ceremonies[listData.ceremonies.length - 1].ceremonyYear, 1970);

    // 2. Single ceremony detail (2025 / 97th)
    const r2025 = await ctx.app.request('/api/awards/ceremonies/2025?body=oscars', {
      headers: authHeaders(adminCookie),
    });
    assert.equal(r2025.status, 200);
    const d2025 = (await r2025.json()) as any;
    assert.equal(d2025.ceremony.ceremonyNumber, 97);
    assert.ok(d2025.winningFilms.length >= 6);
    assert.ok(d2025.actingDirectingWinners.length === 5);
    const anora = d2025.winningFilms.find((f: any) => f.tmdbId === 1064213);
    assert.ok(anora);
    assert.equal(anora.isBestPictureWinner, true);
    assert.equal(anora.winsCount, 5);
    assert.ok(anora.mediaId !== null);
    assert.equal(anora.userState?.status, 'watched');

    // 3. Film dossier (The Brutalist: 549509 -> Adrien Brody arc across 2003 Pianist & 2025 Brutalist!)
    const rDossier = await ctx.app.request('/api/awards/films/549509?body=oscars&year=2025');
    assert.equal(rDossier.status, 200);
    const dossier = (await rDossier.json()) as any;
    assert.equal(dossier.ceremonyYear, 2025);
    assert.equal(dossier.film.winsCount, 3);
    assert.ok(dossier.nominations.length >= 9);
    const brodyArc = dossier.personArcs.find((p: any) => p.personTmdbId === 3490);
    assert.ok(brodyArc, 'expected Adrien Brody 30-year arc spanning Pianist (2003) and Brutalist (2025)');
    assert.ok(brodyArc.totalWins >= 2);
    assert.ok(brodyArc.spanYears >= 20);

    // 4. Chronicle gallery (all, best_picture, decade, curated tag)
    const rAll = await ctx.app.request('/api/awards/chronicle?body=oscars&category=all', {
      headers: authHeaders(adminCookie),
    });
    assert.equal(rAll.status, 200);
    const cAll = (await rAll.json()) as any;
    assert.equal(cAll.totalCount, 57);
    assert.ok(cAll.watchedCount >= 1);
    assert.deepEqual(cAll.availableDecades, ['2020s', '2010s', '2000s', '1990s', '1980s', '1970s']);

    const r1970s = await ctx.app.request('/api/awards/chronicle?body=oscars&category=best_picture&decade=1970s');
    const c1970s = (await r1970s.json()) as any;
    assert.equal(c1970s.items.length, 10);
    assert.ok(c1970s.items.every((i: any) => i.ceremonyYear >= 1970 && i.ceremonyYear <= 1979));

    const rDec = await ctx.app.request('/api/awards/chronicle?body=oscars&category=best_picture&decade=2020s');
    const cDec = (await rDec.json()) as any;
    assert.ok(cDec.items.length >= 6 && cDec.items.every((i: any) => i.ceremonyYear >= 2020));

    const rSweep = await ctx.app.request('/api/awards/chronicle?body=oscars&tag=sweep');
    const cSweep = (await rSweep.json()) as any;
    assert.ok(cSweep.items.length >= 1 && cSweep.items.every((i: any) => i.winsCount >= 5));

    const rNonEn = await ctx.app.request('/api/awards/chronicle?body=oscars&tag=non_english');
    const cNonEn = (await rNonEn.json()) as any;
    assert.ok(cNonEn.items.some((i: any) => i.tmdbId === 496243));

    // DetailPage & PersonDetailPage award badges attached seamlessly
    const anoraRow = ctx.db.prepare(`SELECT id FROM media_items WHERE tmdb_id = 1064213`).get() as { id: number };
    const mDetail = (await (await ctx.app.request(`/api/media/${anoraRow.id}`)).json()) as any;
    assert.ok(Array.isArray(mDetail.awards) && mDetail.awards.length === 1);
    assert.equal(mDetail.awards[0].isBestPictureWinner, true);

    const brodyRow = ctx.db.prepare(`SELECT id FROM people WHERE tmdb_person_id = 3490`).get() as { id: number };
    const pDetail = (await (await ctx.app.request(`/api/people/${brodyRow.id}`)).json()) as any;
    assert.ok(pDetail.awards && pDetail.awards.totalWins >= 2);
  });

  it('guards awards_media_sync with TMDB quota reserve and skips awards_ai_curate gracefully when unconfigured', async () => {
    const curateRes = await ctx.app.request('/api/admin/awards/curate', {
      method: 'POST',
      headers: authHeaders(adminCookie),
    });
    assert.equal(curateRes.status, 400);
    const curateBody = (await curateRes.json()) as any;
    assert.equal(curateBody.skipped, true);

    // Push TMDB usage close to limit (remaining < 80) -> awards_media_sync must remain pending
    const prevLimits = ctx.configManager.get().limits;
    ctx.configManager.update({ tmdbApiKey: 'dummy-test-key', limits: { tmdbDailyLimit: 200 } });
    ctx.db
      .prepare(
        `INSERT INTO api_usage (provider, day_utc, request_count) VALUES ('tmdb', ?, 150)
         ON CONFLICT(provider, day_utc) DO UPDATE SET request_count = 150`
      )
      .run(getTodayUtc());

    const enq = ctx.jobWorker.enqueue('awards_media_sync', { tmdbId: 999991, mediaType: 'movie', year: 2027 }, 15);
    assert.equal(enq, true);
    await ctx.jobWorker.tick();
    const stillPending = ctx.db
      .prepare(`SELECT status FROM jobs WHERE job_type = 'awards_media_sync' LIMIT 1`)
      .get() as { status: string };
    assert.equal(stillPending.status, 'pending');

    ctx.configManager.update({ tmdbApiKey: '', limits: prevLimits });
    ctx.db.prepare(`DELETE FROM jobs WHERE job_type = 'awards_media_sync'`).run();
  });

  it('enforces READ_ONLY_MODE=true (GET /api/awards/* 200, POST /api/admin/awards/* 403)', async () => {
    const roDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-awards-ro-'));
    let writer: ReturnType<typeof createCineboxApp> | undefined;
    let reader: ReturnType<typeof createCineboxApp> | undefined;
    try {
      writer = createCineboxApp({ dataDir: roDir });
      importOscarsSeed(writer.db);
      // Seed a media item with a dead/uncached YouTube key to verify readOnly /media/yt fallback
      const bdDir = path.join(roDir, 'media', 'backdrop');
      fs.mkdirSync(bdDir, { recursive: true });
      const fakeWebp = Buffer.from(
        'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=',
        'base64'
      );
      fs.writeFileSync(path.join(bdDir, 'anora_test.webp'), fakeWebp);
      const mRow = writer.db
        .prepare(
          `INSERT INTO media_items (tmdb_id, media_type, title_zh, title_original, release_year, backdrop_path, popularity, vote_count)
           VALUES (1064213, 'movie', '阿诺拉', 'Anora', 2024, 'backdrop/anora_test.webp', 100, 1000)`
        )
        .run();
      writer.db
        .prepare(`INSERT INTO media_videos (media_id, youtube_key, title, video_type, language) VALUES (?, 'DeadKey1234', 'Dead Trailer', 'Trailer', 'en')`)
        .run(Number(mRow.lastInsertRowid));
      writer.db.close();
      writer = undefined;

      reader = createCineboxApp({ dataDir: roDir, readOnly: true });
      for (const p of [
        '/api/awards/ceremonies?body=oscars',
        '/api/awards/ceremonies/2025?body=oscars',
        '/api/awards/films/1064213?body=oscars&year=2025',
        '/api/awards/chronicle?body=oscars&category=all',
      ]) {
        const res = await reader.app.request(p);
        assert.equal(res.status, 200, `expected 200 for ${p}`);
      }

      for (const p of ['/api/admin/awards/seed', '/api/admin/awards/sync', '/api/admin/awards/curate']) {
        const res = await reader.app.request(p, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        assert.equal(res.status, 403, `expected 403 for ${p}`);
      }

      const ytFallback = await reader.app.request('/media/yt/DeadKey1234.webp');
      assert.equal(ytFallback.status, 200);
      assert.equal(ytFallback.headers.get('Content-Type'), 'image/webp');
    } finally {
      writer?.db.close();
      reader?.db.close();
      fs.rmSync(roDir, { recursive: true, force: true });
    }
  });

  it('migrates legacy CHECK(oscars|emmys) DBs losslessly to support golden_globes and new media_awards columns', () => {
    const legDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-awards-legacy-'));
    const dbPath = path.join(legDir, 'cinebox.db');
    let rawDb: DatabaseSync | undefined;
    try {
      rawDb = new DatabaseSync(dbPath);
      rawDb.exec(`
        CREATE TABLE award_ceremonies (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          award_body TEXT NOT NULL CHECK (award_body IN ('oscars', 'emmys')),
          ceremony_number INTEGER NOT NULL,
          ceremony_year INTEGER NOT NULL,
          ceremony_date TEXT,
          status TEXT NOT NULL DEFAULT 'finalized',
          editorial_tagline TEXT,
          highlights_json TEXT,
          synced_at TEXT NOT NULL,
          UNIQUE(award_body, ceremony_year)
        );
        CREATE TABLE media_awards (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          award_body TEXT NOT NULL CHECK (award_body IN ('oscars', 'emmys')),
          ceremony_year INTEGER NOT NULL,
          ceremony_number INTEGER NOT NULL,
          category_key TEXT NOT NULL,
          category_name_zh TEXT NOT NULL,
          category_group TEXT NOT NULL,
          is_winner INTEGER NOT NULL DEFAULT 0,
          tmdb_id INTEGER,
          media_type TEXT NOT NULL DEFAULT 'movie',
          imdb_id TEXT,
          film_title_zh TEXT,
          film_title_en TEXT,
          person_tmdb_id INTEGER,
          recipient_name TEXT,
          character_or_note TEXT,
          dedupe_key TEXT NOT NULL,
          source TEXT DEFAULT 'seed',
          created_at TEXT NOT NULL,
          UNIQUE(award_body, ceremony_year, category_key, dedupe_key)
        );
        CREATE TABLE award_film_notes (
          award_body TEXT NOT NULL CHECK (award_body IN ('oscars', 'emmys')),
          ceremony_year INTEGER NOT NULL,
          tmdb_id INTEGER NOT NULL,
          media_type TEXT NOT NULL DEFAULT 'movie',
          citation_zh TEXT,
          llm_model TEXT,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (award_body, ceremony_year, tmdb_id, media_type)
        );
        INSERT INTO award_ceremonies (award_body, ceremony_number, ceremony_year, status, synced_at)
        VALUES ('oscars', 97, 2025, 'finalized', '2026-01-01');
        INSERT INTO media_awards (
          award_body, ceremony_year, ceremony_number, category_key, category_name_zh, category_group,
          is_winner, tmdb_id, media_type, film_title_en, dedupe_key, created_at
        ) VALUES ('oscars', 2025, 97, 'best_picture', '最佳影片', 'top', 1, 1064213, 'movie', 'Anora', 'tmdb:1064213', '2026-01-01');
        INSERT INTO award_film_notes (award_body, ceremony_year, tmdb_id, media_type, citation_zh, updated_at)
        VALUES ('oscars', 2025, 1064213, 'movie', 'legacy note', '2026-01-01');
      `);

      // Running migrations upgrades CHECK constraints & adds track/network/season_number losslessly
      runMigrations(rawDb);
      // Re-running is strictly idempotent
      runMigrations(rawDb);

      const preserved = rawDb.prepare(`SELECT COUNT(*) AS cnt FROM media_awards WHERE award_body = 'oscars'`).get() as { cnt: number };
      assert.equal(preserved.cnt, 1);
      const preservedNote = rawDb.prepare(`SELECT citation_zh FROM award_film_notes WHERE award_body = 'oscars'`).get() as { citation_zh: string };
      assert.equal(preservedNote.citation_zh, 'legacy note');

      // New CHECK constraint accepts golden_globes and new optional columns
      rawDb
        .prepare(
          `INSERT INTO award_ceremonies (award_body, ceremony_number, ceremony_year, status, synced_at)
           VALUES ('golden_globes', 82, 2025, 'finalized', '2026-01-02')`
        )
        .run();
      rawDb
        .prepare(
          `INSERT INTO media_awards (
             award_body, ceremony_year, ceremony_number, category_key, category_name_zh, category_group,
             is_winner, tmdb_id, media_type, film_title_en, track, network, season_number, dedupe_key, created_at
           ) VALUES ('golden_globes', 2025, 82, 'best_tv_drama', '剧情类最佳剧集', 'top', 1, 126308, 'tv', 'Shōgun', 'drama', 'FX', 1, 'tmdb-tv:126308', '2026-01-02')`
        )
        .run();
    } finally {
      rawDb?.close();
      fs.rmSync(legDir, { recursive: true, force: true });
    }
  });

  it('supports Emmys (TV, track, network, season_number, multi-director/writer) and mixed Golden Globes without collisions', async () => {
    // Insert a TV series sharing tmdb_id=496243 with movie Parasite (496243) to verify composite (tmdb_id, media_type) isolation!
    ctx.db
      .prepare(
        `INSERT INTO media_items (
           tmdb_id, media_type, imdb_id, title_zh, title_original, release_year,
           original_language, studios_json, popularity, vote_count
         ) VALUES
         (126308, 'tv', 'tt2788316', '幕府将军', 'Shōgun', 2024, 'ja', '["FX","Hulu"]', 140, 2200),
         (496243, 'tv', 'tt9999999', '同名测试剧集', 'Same ID Test Series', 2024, 'en', '["HBO"]', 50, 300)`
      )
      .run();

    // Verify Emmy dedupe keys include person/episode for directing/writing & distinguish movie vs tv IDs
    const kDir1 = buildAwardDedupeKey({
      awardBody: 'emmys',
      mediaType: 'tv',
      tmdbId: 126308,
      categoryKey: 'best_drama_directing',
      categoryGroup: 'acting_directing',
      personTmdbId: 1001,
      recipientName: 'Director A',
      characterOrNote: 'Ep 1',
    });
    const kDir2 = buildAwardDedupeKey({
      awardBody: 'emmys',
      mediaType: 'tv',
      tmdbId: 126308,
      categoryKey: 'best_drama_directing',
      categoryGroup: 'acting_directing',
      personTmdbId: 1002,
      recipientName: 'Director B',
      characterOrNote: 'Ep 9',
    });
    assert.notEqual(kDir1, kDir2);
    assert.ok(kDir1.startsWith('tmdb-tv:126308:'));

    const movieKey = buildAwardDedupeKey({
      awardBody: 'golden_globes',
      mediaType: 'movie',
      tmdbId: 496243,
      categoryKey: 'best_motion_picture_drama',
      categoryGroup: 'top',
    });
    const tvKey = buildAwardDedupeKey({
      awardBody: 'golden_globes',
      mediaType: 'tv',
      tmdbId: 496243,
      categoryKey: 'best_tv_drama',
      categoryGroup: 'top',
    });
    assert.notEqual(movieKey, tvKey);

    // Seed synthetic Emmys 2024 (76th) reusing Adrien Brody (3490) to confirm multi-award person summary
    upsertCeremonyAndAwards(
      ctx.db,
      [{ awardBody: 'emmys', ceremonyNumber: 76, ceremonyYear: 2024, ceremonyDate: '2024-09-15', status: 'finalized' }],
      [
        {
          ceremonyYear: 2024,
          ceremonyNumber: 76,
          categoryKey: 'best_drama_series',
          categoryNameZh: '剧情类最佳剧集',
          categoryGroup: 'top',
          isWinner: true,
          tmdbId: 126308,
          mediaType: 'tv',
          imdbId: 'tt2788316',
          filmTitleZh: '幕府将军',
          filmTitleEn: 'Shōgun',
          personTmdbId: null,
          recipientName: null,
          characterOrNote: null,
          track: 'drama',
          network: 'FX',
          seasonNumber: 1,
        },
        {
          ceremonyYear: 2024,
          ceremonyNumber: 76,
          categoryKey: 'best_drama_directing',
          categoryNameZh: '剧情类最佳导演',
          categoryGroup: 'acting_directing',
          isWinner: true,
          tmdbId: 126308,
          mediaType: 'tv',
          imdbId: 'tt2788316',
          filmTitleZh: '幕府将军',
          filmTitleEn: 'Shōgun',
          personTmdbId: 1001,
          recipientName: 'Frederick E.O. Toye',
          characterOrNote: 'Crimson Sky',
          track: 'drama',
          network: 'FX',
          seasonNumber: 1,
        },
        {
          ceremonyYear: 2024,
          ceremonyNumber: 76,
          categoryKey: 'best_drama_directing',
          categoryNameZh: '剧情类最佳导演',
          categoryGroup: 'acting_directing',
          isWinner: false,
          tmdbId: 126308,
          mediaType: 'tv',
          imdbId: 'tt2788316',
          filmTitleZh: '幕府将军',
          filmTitleEn: 'Shōgun',
          personTmdbId: 1002,
          recipientName: 'Jonathan van Tulleken',
          characterOrNote: 'Anjin',
          track: 'drama',
          network: 'FX',
          seasonNumber: 1,
        },
        {
          ceremonyYear: 2024,
          ceremonyNumber: 76,
          categoryKey: 'best_drama_actor',
          categoryNameZh: '剧情类最佳男主角',
          categoryGroup: 'acting_directing',
          isWinner: true,
          tmdbId: 126308,
          mediaType: 'tv',
          imdbId: 'tt2788316',
          filmTitleZh: '幕府将军',
          filmTitleEn: 'Shōgun',
          personTmdbId: 3490,
          recipientName: 'Adrien Brody',
          characterOrNote: null,
          track: 'drama',
          network: 'FX',
          seasonNumber: 1,
        },
      ],
      { awardBody: 'emmys' }
    );

    // Seed mixed Golden Globes (movie + tv sharing tmdb_id=496243)
    upsertCeremonyAndAwards(
      ctx.db,
      [{ awardBody: 'golden_globes', ceremonyNumber: 82, ceremonyYear: 2025, ceremonyDate: '2025-01-05', status: 'finalized' }],
      [
        {
          ceremonyYear: 2025,
          ceremonyNumber: 82,
          categoryKey: 'best_motion_picture_drama',
          categoryNameZh: '剧情片最佳影片',
          categoryGroup: 'top',
          isWinner: true,
          tmdbId: 496243,
          mediaType: 'movie',
          imdbId: 'tt6751668',
          filmTitleZh: '寄生虫',
          filmTitleEn: 'Parasite',
          personTmdbId: null,
          recipientName: null,
          characterOrNote: null,
        },
        {
          ceremonyYear: 2025,
          ceremonyNumber: 82,
          categoryKey: 'best_tv_drama',
          categoryNameZh: '剧情类最佳剧集',
          categoryGroup: 'top',
          isWinner: true,
          tmdbId: 496243,
          mediaType: 'tv',
          imdbId: 'tt9999999',
          filmTitleZh: '同名测试剧集',
          filmTitleEn: 'Same ID Test Series',
          personTmdbId: null,
          recipientName: null,
          characterOrNote: null,
          network: 'HBO',
        },
      ],
      { awardBody: 'golden_globes' }
    );

    // Verify both directing rows persisted (no silent overwrite!)
    const dirRows = ctx.db
      .prepare(`SELECT COUNT(*) AS cnt FROM media_awards WHERE award_body = 'emmys' AND category_key = 'best_drama_directing'`)
      .get() as { cnt: number };
    assert.equal(dirRows.cnt, 2);

    // Verify Emmys API endpoints return 200 with TV records + network highlights + track/season_number
    const rList = await ctx.app.request('/api/awards/ceremonies?body=emmys');
    assert.equal(rList.status, 200);
    const listData = (await rList.json()) as any;
    assert.equal(listData.awardBody, 'emmys');
    assert.equal(listData.ceremonies.length, 1);
    assert.equal(listData.ceremonies[0].bestPicture?.tmdbId, 126308);
    assert.deepEqual(listData.ceremonies[0].highlights?.topStudios, ['FX']);

    const rDetail = await ctx.app.request('/api/awards/ceremonies/2024?body=emmys');
    assert.equal(rDetail.status, 200);
    const dData = (await rDetail.json()) as any;
    assert.equal(dData.ceremony.ceremonyNumber, 76);
    assert.equal(dData.winningFilms[0].network, 'FX');
    assert.equal(dData.winningFilms[0].track, 'drama');
    assert.equal(dData.actingDirectingWinners.length, 2);

    const rDossier = await ctx.app.request('/api/awards/films/126308?body=emmys&year=2024');
    assert.equal(rDossier.status, 200);
    const dosData = (await rDossier.json()) as any;
    assert.equal(dosData.awardBody, 'emmys');
    assert.equal(dosData.film.mediaType, 'tv');
    assert.equal(dosData.nominations.length, 4);
    assert.equal(dosData.nominations[0].seasonNumber, 1);
    assert.equal(dosData.nominations[0].track, 'drama');

    const rChron = await ctx.app.request('/api/awards/chronicle?body=emmys&category=all');
    assert.equal(rChron.status, 200);
    const cData = (await rChron.json()) as any;
    assert.equal(cData.totalCount, 1);
    assert.equal(cData.items[0].tmdbId, 126308);

    // Mixed Golden Globes movie/tv isolation
    const rGg = await ctx.app.request('/api/awards/ceremonies/2025?body=golden_globes');
    assert.equal(rGg.status, 200);
    const ggData = (await rGg.json()) as any;
    assert.equal(ggData.winningFilms.length, 2);

    const rGgTv = await ctx.app.request('/api/awards/films/496243?body=golden_globes&mediaType=tv');
    assert.equal(rGgTv.status, 200);
    const ggTvData = (await rGgTv.json()) as any;
    assert.equal(ggTvData.film.mediaType, 'tv');

    // DetailPage & PersonDetailPage badges reflect Emmys & multi-award summaries
    const shogunRow = ctx.db.prepare(`SELECT id FROM media_items WHERE tmdb_id = 126308 AND media_type = 'tv'`).get() as { id: number };
    const mDetail = (await (await ctx.app.request(`/api/media/${shogunRow.id}`)).json()) as any;
    assert.ok(mDetail.awards.some((b: any) => b.awardBody === 'emmys' && b.isTopWinner === true && b.mediaType === 'tv'));

    const brodyRow = ctx.db.prepare(`SELECT id FROM people WHERE tmdb_person_id = 3490`).get() as { id: number };
    const pDetail = (await (await ctx.app.request(`/api/people/${brodyRow.id}`)).json()) as any;
    assert.ok(Array.isArray(pDetail.awardsByBody));
    assert.deepEqual(
      pDetail.awardsByBody.map((s: any) => s.awardBody),
      ['oscars', 'emmys']
    );
  });

  it('imports 1996-2026 Emmys seed idempotently and exposes trackWinners, networkBreakdown, cumulativeTotals, and seriesArc', async () => {
    const seedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-emmys-seed-test-'));
    let appCtx: ReturnType<typeof createCineboxApp> | undefined;
    try {
      appCtx = createCineboxApp({ dataDir: seedDir });
      // Insert Succession (76331) for multi-edition dynasty arc verification
      appCtx.db
        .prepare(
          `INSERT INTO media_items (tmdb_id, media_type, imdb_id, title_zh, title_original, release_year, popularity, vote_count)
           VALUES (76331, 'tv', 'tt7660850', '继承之战', 'Succession', 2018, 90, 2000)`
        )
        .run();

      const s1 = importAwardSeed(appCtx.db, 'emmys');
      assert.equal(s1.ceremoniesUpserted, 57);
      assert.ok(s1.awardsInserted >= 3000, `expected >= 3000 emmy rows, got ${s1.awardsInserted}`);

      const count1 = (
        appCtx.db.prepare(`SELECT COUNT(*) AS cnt FROM media_awards WHERE award_body = 'emmys'`).get() as {
          cnt: number;
        }
      ).cnt;
      const s2 = importAwardSeed(appCtx.db, 'emmys');
      const count2 = (
        appCtx.db.prepare(`SELECT COUNT(*) AS cnt FROM media_awards WHERE award_body = 'emmys'`).get() as {
          cnt: number;
        }
      ).cnt;
      assert.equal(s2.awardsInserted, 0);
      assert.equal(count2, count1);

      // 75th (2023) & 76th (2024) stored under season years without collision
      const listRes = await appCtx.app.request('/api/awards/ceremonies?body=emmys');
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as any;
      assert.equal(listJson.ceremonies.length, 57);
      const c75 = listJson.ceremonies.find((c: any) => c.ceremonyYear === 2023);
      const c76 = listJson.ceremonies.find((c: any) => c.ceremonyYear === 2024);
      assert.equal(c75?.ceremonyNumber, 75);
      assert.equal(c76?.ceremonyNumber, 76);

      // 76th detail has trackWinners (drama, comedy, limited) & standardized networkBreakdown
      const d76Res = await appCtx.app.request('/api/awards/ceremonies/2024?body=emmys');
      assert.equal(d76Res.status, 200);
      const d76 = (await d76Res.json()) as any;
      assert.ok(d76.trackWinners?.drama, 'expected drama trackWinner');
      assert.ok(d76.trackWinners?.comedy, 'expected comedy trackWinner');
      assert.ok(d76.trackWinners?.limited, 'expected limited trackWinner');
      assert.ok(Array.isArray(d76.networkBreakdown) && d76.networkBreakdown.length >= 3);
      assert.ok(
        d76.networkBreakdown.every((n: any) => n.network !== 'Max'),
        'Max must be normalized to HBO Max'
      );

      // Multi-edition dossier for Succession: edition counts strictly separated from cumulativeTotals
      const sucRes = await appCtx.app.request('/api/awards/films/76331?body=emmys&year=2023');
      assert.equal(sucRes.status, 200);
      const suc = (await sucRes.json()) as any;
      assert.equal(suc.ceremonyYear, 2023);
      assert.equal(suc.ceremonyNumber, 75);
      assert.ok(suc.cumulativeTotals, 'expected cumulativeTotals');
      assert.ok(suc.cumulativeTotals.editionsCount >= 3, 'Succession spans >= 3 Emmy editions');
      assert.ok(suc.cumulativeTotals.winsCount > suc.film.winsCount, 'cumulative wins exceed single edition');
      assert.ok(Array.isArray(suc.seriesArc) && suc.seriesArc.length >= 3);

      // Chronicle endpoint works with Emmys categories
      const chronRes = await appCtx.app.request('/api/awards/chronicle?body=emmys&category=best_drama_series');
      assert.equal(chronRes.status, 200);
      const chron = (await chronRes.json()) as any;
      assert.ok(chron.totalCount >= 28);
    } finally {
      appCtx?.db.close();
      fs.rmSync(seedDir, { recursive: true, force: true });
    }
  });

  it('prioritizes missing oscars -> golden_globes -> emmys before regular expand tracks', async () => {
    const expDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-awards-expand-test-'));
    let appCtx: ReturnType<typeof createCineboxApp> | undefined;
    try {
      appCtx = createCineboxApp({ dataDir: expDir });
      appCtx.configManager.update({
        tmdbApiKey: 'mock-key-no-network',
        limits: { maxLibraryItems: 200, expandBatchSize: 10 },
      });

      // Pre-seed 1 existing movie (should be excluded from missing award targets)
      appCtx.db
        .prepare(
          `INSERT INTO media_items (tmdb_id, media_type, title_zh, title_original, release_year, popularity, vote_count)
           VALUES (1000, 'movie', '已存在电影', 'Existing Movie', 2024, 10, 100)`
        )
        .run();

      upsertCeremonyAndAwards(
        appCtx.db,
        [{ awardBody: 'oscars', ceremonyNumber: 96, ceremonyYear: 2024, ceremonyDate: '2024-03-10', status: 'finalized' }],
        [
          {
            ceremonyYear: 2024,
            ceremonyNumber: 96,
            categoryKey: 'best_picture',
            categoryNameZh: '最佳影片',
            categoryGroup: 'top',
            isWinner: true,
            tmdbId: 1000,
            mediaType: 'movie',
            imdbId: null,
            filmTitleZh: '已存在电影',
            filmTitleEn: 'Existing Movie',
            personTmdbId: null,
            recipientName: null,
            characterOrNote: null,
          },
          {
            ceremonyYear: 2024,
            ceremonyNumber: 96,
            categoryKey: 'best_picture',
            categoryNameZh: '最佳影片',
            categoryGroup: 'top',
            isWinner: false,
            tmdbId: 1001,
            mediaType: 'movie',
            imdbId: null,
            filmTitleZh: '奥斯卡提名旧',
            filmTitleEn: 'Oscar Nom 2024',
            personTmdbId: null,
            recipientName: null,
            characterOrNote: null,
          },
          {
            ceremonyYear: 2024,
            ceremonyNumber: 96,
            categoryKey: 'best_director',
            categoryNameZh: '最佳导演',
            categoryGroup: 'acting_directing',
            isWinner: true,
            tmdbId: 1002,
            mediaType: 'movie',
            imdbId: null,
            filmTitleZh: '奥斯卡获奖',
            filmTitleEn: 'Oscar Win 2024',
            personTmdbId: null,
            recipientName: null,
            characterOrNote: null,
          },
        ],
        { awardBody: 'oscars' }
      );

      upsertCeremonyAndAwards(
        appCtx.db,
        [{ awardBody: 'golden_globes', ceremonyNumber: 82, ceremonyYear: 2025, ceremonyDate: '2025-01-05', status: 'finalized' }],
        [
          {
            ceremonyYear: 2025,
            ceremonyNumber: 82,
            categoryKey: 'best_motion_picture_drama',
            categoryNameZh: '剧情片最佳影片',
            categoryGroup: 'top',
            isWinner: true,
            tmdbId: 2001,
            mediaType: 'movie',
            imdbId: null,
            filmTitleZh: '金球奖电影',
            filmTitleEn: 'Globe Win 2025',
            personTmdbId: null,
            recipientName: null,
            characterOrNote: null,
          },
        ],
        { awardBody: 'golden_globes' }
      );

      upsertCeremonyAndAwards(
        appCtx.db,
        [{ awardBody: 'emmys', ceremonyNumber: 76, ceremonyYear: 2024, ceremonyDate: '2024-09-15', status: 'finalized' }],
        [
          {
            ceremonyYear: 2024,
            ceremonyNumber: 76,
            categoryKey: 'best_drama_series',
            categoryNameZh: '剧情类最佳剧集',
            categoryGroup: 'top',
            isWinner: true,
            tmdbId: 3001,
            mediaType: 'tv',
            imdbId: null,
            filmTitleZh: '艾美奖剧集',
            filmTitleEn: 'Emmy Win 2024',
            personTmdbId: null,
            recipientName: null,
            characterOrNote: null,
          },
        ],
        { awardBody: 'emmys' }
      );

      // 1. Verify strict priority order: all winners (oscars -> golden_globes -> emmys) first, then nominees, excluding existing 1000
      const targets = appCtx.tmdb.selectMissingAwardMediaTargets(10);
      assert.deepEqual(
        targets.map((t) => `${t.awardBody}:${t.mediaType}:${t.tmdbId}`),
        ['oscars:movie:1002', 'golden_globes:movie:2001', 'emmys:tv:3001', 'oscars:movie:1001']
      );

      // 2. Stub syncMediaDetail & request (zero network calls)
      const syncedCalls: string[] = [];
      let genericRequestCount = 0;
      const insertStub = appCtx.db.prepare(
        `INSERT INTO media_items (tmdb_id, media_type, title_zh, title_original, release_year, popularity, vote_count, source_tag)
         VALUES (?, ?, ?, ?, 2025, 10, 100, ?)`
      );
      (appCtx.tmdb as any).syncMediaDetail = async (
        tmdbId: number,
        mediaType: 'movie' | 'tv',
        sourceTag: string
      ) => {
        syncedCalls.push(`${sourceTag}:${mediaType}:${tmdbId}`);
        const res = insertStub.run(tmdbId, mediaType, `Stub ${tmdbId}`, `Stub ${tmdbId}`, sourceTag);
        return Number(res.lastInsertRowid);
      };
      (appCtx.tmdb as any).request = async (endpoint: string) => {
        genericRequestCount++;
        const isTv = endpoint.includes('/tv');
        return { results: [{ id: isTv ? 9902 : 9901 }] };
      };

      const waitIdle = async () => {
        for (let i = 0; i < 60; i++) {
          if (!appCtx!.tmdb.getTaskState().running) return;
          await new Promise((r) => setTimeout(r, 15));
        }
        throw new Error('Expand task did not finish in time');
      };

      // Summary keeps totalTracks === 12 and notes pending awards when library is below cap
      assert.equal(appCtx.tmdb.getExpandSummary().totalTracks, 12);
      assert.ok(appCtx.tmdb.getExpandSummary().nextTrackLabel.includes('三大奖'));

      // Start expand (limit=10): Phase 1 runs generic tracks first, Phase 2 fills ALL 4 missing award items in priority order
      const start1 = appCtx.tmdb.startExpandLibrary({ limit: 10 });
      assert.equal(start1.started, true);
      await waitIdle();

      assert.ok(genericRequestCount > 0, 'Phase 1 should run generic tracks first');
      const awardCalls = syncedCalls.filter((c) => c.startsWith('oscars:') || c.startsWith('golden_globes:') || c.startsWith('emmys:'));
      assert.deepEqual(awardCalls, [
        'oscars:movie:1002',
        'golden_globes:movie:2001',
        'emmys:tv:3001',
        'oscars:movie:1001',
      ]);
      const firstGenericIdx = syncedCalls.findIndex((c) => !c.startsWith('oscars:') && !c.startsWith('golden_globes:') && !c.startsWith('emmys:'));
      const firstAwardIdx = syncedCalls.findIndex((c) => c.startsWith('oscars:') || c.startsWith('golden_globes:') || c.startsWith('emmys:'));
      assert.ok(firstGenericIdx >= 0 && firstGenericIdx < firstAwardIdx, 'generic tracks must run before awards Phase 2');
      assert.ok(!appCtx.tmdb.hasPendingAwardMedia());

      // 3. When library >= maxLibraryItems, missing awards STILL expand while generic tracks are skipped
      const fillerStmt = appCtx.db.prepare(
        `INSERT INTO media_items (tmdb_id, media_type, title_zh, title_original, release_year, popularity, vote_count)
         VALUES (?, 'movie', 'Filler', 'Filler', 2020, 1, 10)`
      );
      for (let i = 0; i < 205; i++) fillerStmt.run(50000 + i);

      upsertCeremonyAndAwards(
        appCtx.db,
        [{ awardBody: 'golden_globes', ceremonyNumber: 83, ceremonyYear: 2026, ceremonyDate: '2026-01-11', status: 'finalized' }],
        [
          {
            ceremonyYear: 2026,
            ceremonyNumber: 83,
            categoryKey: 'best_motion_picture_drama',
            categoryNameZh: '剧情片最佳影片',
            categoryGroup: 'top',
            isWinner: true,
            tmdbId: 2002,
            mediaType: 'movie',
            imdbId: null,
            filmTitleZh: '金球奖补充',
            filmTitleEn: 'Globe Extra 2026',
            personTmdbId: null,
            recipientName: null,
            characterOrNote: null,
          },
        ],
        { awardBody: 'golden_globes' }
      );

      assert.equal(appCtx.tmdb.getExpandSummary().nextTrackKey, 'awards_golden_globes');
      syncedCalls.length = 0;
      genericRequestCount = 0;

      const start2 = appCtx.tmdb.startExpandLibrary({ limit: 10 });
      assert.equal(start2.started, true);
      assert.ok(start2.trackLabel?.includes('金球奖'));
      await waitIdle();

      assert.deepEqual(syncedCalls, ['golden_globes:movie:2002']);
      assert.equal(genericRequestCount, 0, 'must skip generic tracks when at/above maxLibraryItems');
      assert.equal(appCtx.tmdb.startExpandLibrary({ limit: 10 }).started, false, 'should stop once awards are complete and cap reached');
    } finally {
      appCtx?.db.close();
      fs.rmSync(expDir, { recursive: true, force: true });
    }
  });

  it('serves GET /api/awards/dossier with title fallback for tmdb_id IS NULL records and normalized matching', async () => {
    const nullDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-awards-dossier-title-'));
    let appCtx: ReturnType<typeof createCineboxApp> | undefined;
    try {
      appCtx = createCineboxApp({ dataDir: nullDir });
      upsertCeremonyAndAwards(
        appCtx.db,
        [
          { awardBody: 'emmys', ceremonyNumber: 77, ceremonyYear: 2025, ceremonyDate: '2025-09-14', status: 'finalized' },
          { awardBody: 'emmys', ceremonyNumber: 78, ceremonyYear: 2026, ceremonyDate: '2026-09-13', status: 'finalized' },
        ],
        [
          {
            ceremonyYear: 2025,
            ceremonyNumber: 77,
            categoryKey: 'best_limited_series',
            categoryNameZh: '最佳限定剧',
            categoryGroup: 'top',
            isWinner: false,
            tmdbId: null,
            mediaType: 'tv',
            imdbId: null,
            filmTitleZh: '幸运有八只触手',
            filmTitleEn: 'Remarkably Bright Creatures',
            personTmdbId: null,
            recipientName: null,
            characterOrNote: null,
            track: 'limited',
            network: 'Netflix',
          },
          {
            ceremonyYear: 2026,
            ceremonyNumber: 78,
            categoryKey: 'best_limited_actress',
            categoryNameZh: '限定剧最佳女主角',
            categoryGroup: 'acting_directing',
            isWinner: true,
            tmdbId: null,
            mediaType: 'tv',
            imdbId: null,
            filmTitleZh: '幸运有八只触手',
            filmTitleEn: 'Remarkably Bright Creatures',
            personTmdbId: null,
            recipientName: '莎莉·菲尔德',
            characterOrNote: null,
            track: 'limited',
            network: 'Netflix',
          },
        ],
        { awardBody: 'emmys' }
      );

      // Exact English title match
      const exactRes = await appCtx.app.request(
        '/api/awards/dossier?body=emmys&year=2026&title=Remarkably+Bright+Creatures&mediaType=tv'
      );
      assert.equal(exactRes.status, 200);
      const exact = (await exactRes.json()) as any;
      assert.equal(exact.ceremonyYear, 2026);
      assert.equal(exact.film.tmdbId, null);
      assert.equal(exact.film.mediaId, null);
      assert.equal(exact.nominations.length, 1);
      assert.equal(exact.nominations[0].isWinner, true);
      assert.equal(exact.cumulativeTotals.editionsCount, 2);
      assert.equal(exact.cumulativeTotals.winsCount, 1);
      assert.equal(exact.cumulativeTotals.nominationsCount, 2);
      assert.equal(exact.otherYears.length, 1);
      assert.equal(exact.otherYears[0].ceremonyYear, 2025);

      // Normalized fallback (casing/extra whitespace differences via normalizeAwardText)
      const normRes = await appCtx.app.request(
        '/api/awards/dossier?body=emmys&year=2026&title=++remarkably+++BRIGHT+creatures++'
      );
      assert.equal(normRes.status, 200);
      const norm = (await normRes.json()) as any;
      assert.equal(norm.film.titleOriginal, 'Remarkably Bright Creatures');

      // Chinese title match
      const zhRes = await appCtx.app.request(
        `/api/awards/dossier?body=emmys&year=2026&title=${encodeURIComponent('幸运有八只触手')}`
      );
      assert.equal(zhRes.status, 200);

      // Unknown title returns 404; missing both returns 400
      const notFoundRes = await appCtx.app.request('/api/awards/dossier?body=emmys&title=NonExistentShowXYZ');
      assert.equal(notFoundRes.status, 404);
      const badReqRes = await appCtx.app.request('/api/awards/dossier?body=emmys');
      assert.equal(badReqRes.status, 400);
    } finally {
      appCtx?.db.close();
      fs.rmSync(nullDir, { recursive: true, force: true });
    }
  });

  it('backfills historical Emmy track for craft-only winning years and preserves multi-winner craft cards', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-emmys-track-backfill-'));
    let appCtx: ReturnType<typeof createCineboxApp> | undefined;
    try {
      appCtx = createCineboxApp({ dataDir: dir });
      upsertCeremonyAndAwards(
        appCtx.db,
        [
          { awardBody: 'emmys', ceremonyNumber: 74, ceremonyYear: 2022, ceremonyDate: '2022-09-12', status: 'finalized' },
          { awardBody: 'emmys', ceremonyNumber: 78, ceremonyYear: 2026, ceremonyDate: '2026-09-13', status: 'finalized' },
        ],
        [
          {
            ceremonyYear: 2022,
            ceremonyNumber: 74,
            categoryKey: 'best_drama_series',
            categoryNameZh: '剧情类最佳剧集',
            categoryGroup: 'top',
            isWinner: false,
            tmdbId: 66732,
            mediaType: 'tv',
            imdbId: 'tt4574334',
            filmTitleZh: '怪奇物语',
            filmTitleEn: 'Stranger Things',
            personTmdbId: null,
            recipientName: null,
            characterOrNote: null,
            track: 'drama',
            network: 'Netflix',
          },
          {
            ceremonyYear: 2026,
            ceremonyNumber: 78,
            categoryKey: 'best_visual_effects',
            categoryNameZh: '最佳视觉效果',
            categoryGroup: 'craft',
            isWinner: true,
            tmdbId: 66732,
            mediaType: 'tv',
            imdbId: 'tt4574334',
            filmTitleZh: '怪奇物语',
            filmTitleEn: 'Stranger Things',
            personTmdbId: null,
            recipientName: 'Betsy Paterson',
            characterOrNote: null,
            track: null,
            network: 'Netflix',
          },
          {
            ceremonyYear: 2026,
            ceremonyNumber: 78,
            categoryKey: 'best_visual_effects',
            categoryNameZh: '最佳视觉效果',
            categoryGroup: 'craft',
            isWinner: true,
            tmdbId: 220102,
            mediaType: 'tv',
            imdbId: null,
            filmTitleZh: '暗影蜘蛛侠',
            filmTitleEn: 'Spider-Noir',
            personTmdbId: null,
            recipientName: 'Hnedel Maximore',
            characterOrNote: null,
            track: null,
            network: 'MGM+',
          },
          {
            ceremonyYear: 2026,
            ceremonyNumber: 78,
            categoryKey: 'best_visual_effects',
            categoryNameZh: '最佳视觉效果',
            categoryGroup: 'craft',
            isWinner: true,
            tmdbId: 220102,
            mediaType: 'tv',
            imdbId: null,
            filmTitleZh: '暗影蜘蛛侠',
            filmTitleEn: 'Spider-Noir',
            personTmdbId: 9001,
            recipientName: 'Co-Supervisor',
            characterOrNote: null,
            track: null,
            network: 'MGM+',
          },
        ],
        { awardBody: 'emmys' }
      );

      const res = await appCtx.app.request('/api/awards/ceremonies/2026?body=emmys');
      assert.equal(res.status, 200);
      const data = (await res.json()) as any;

      // Stranger Things had drama track in 2022 -> backfilled to 'drama' in 2026
      const st = data.winningFilms.find((f: any) => f.tmdbId === 66732);
      assert.ok(st);
      assert.equal(st.track, 'drama');

      // Spider-Noir has never entered a main track -> remains null (shown under Craft tab)
      const sn = data.winningFilms.find((f: any) => f.tmdbId === 220102);
      assert.ok(sn);
      assert.equal(sn.track, null);

      // Multi-winner craft category keeps BOTH shows, while collapsing duplicate recipients for Spider-Noir
      const vfxCards = data.craftWinners.filter((c: any) => c.categoryKey === 'best_visual_effects');
      assert.equal(vfxCards.length, 2);
      assert.deepEqual(
        vfxCards.map((c: any) => c.tmdbId).sort((a: number, b: number) => a - b),
        [66732, 220102]
      );
    } finally {
      appCtx?.db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves exact competing Emmy seasonNumber and seasonAirYear from tv_seasons while guarding remake mismatches', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-awards-emmy-seasons-'));
    let appCtx: ReturnType<typeof createCineboxApp> | undefined;
    try {
      appCtx = createCineboxApp({ dataDir: dir });
      const db = appCtx.db;
      const now = new Date().toISOString();

      const insMedia = db.prepare(
        `INSERT INTO media_items (tmdb_id, media_type, title_zh, title_original, release_year, release_date, created_at, updated_at)
         VALUES (?, 'tv', ?, ?, ?, ?, ?, ?)`
      );
      const stMediaId = Number(insMedia.run(66732, '怪奇物语', 'Stranger Things', 2016, '2016-07-15', now, now).lastInsertRowid);
      const foMediaId = Number(insMedia.run(106379, '辐射', 'Fallout', 2024, '2024-04-10', now, now).lastInsertRowid);
      const shMediaId = Number(insMedia.run(95480, '流人', 'Slow Horses', 2022, '2022-04-01', now, now).lastInsertRowid);
      const scMediaId = Number(insMedia.run(999001, '实习医生风云', 'Scrubs', 2026, '2026-02-25', now, now).lastInsertRowid);

      const insSeason = db.prepare(
        `INSERT INTO tv_seasons (media_id, season_number, name, episode_count, air_date)
         VALUES (?, ?, ?, ?, ?)`
      );
      // Stranger Things: S1 2016 .. S5 2025-11-26 (in 2026 Emmy window)
      insSeason.run(stMediaId, 1, '第 1 季', 8, '2016-07-15');
      insSeason.run(stMediaId, 5, '第 5 季', 8, '2025-11-26');
      // Fallout: S1 2024-04-10, S2 2025-12-16 (in 2026 window)
      insSeason.run(foMediaId, 1, '第 1 季', 8, '2024-04-10');
      insSeason.run(foMediaId, 2, '第 2 季', 8, '2025-12-16');
      // Slow Horses: S5 2025-09-24 (in 2026 window), S6 2026-09-16 (AFTER May 31 cutoff -> excluded!)
      insSeason.run(shMediaId, 5, '第 5 季', 6, '2025-09-24');
      insSeason.run(shMediaId, 6, '第 6 季', 6, '2026-09-16');
      // Scrubs remake: S1 2026-02-25 matched against 2007 ceremony -> must return null
      insSeason.run(scMediaId, 1, '第 1 季', 10, '2026-02-25');

      upsertCeremonyAndAwards(
        db,
        [
          { awardBody: 'emmys', ceremonyNumber: 59, ceremonyYear: 2007, ceremonyDate: '2007-09-16', status: 'finalized' },
          { awardBody: 'emmys', ceremonyNumber: 74, ceremonyYear: 2022, ceremonyDate: '2022-09-12', status: 'finalized' },
          { awardBody: 'emmys', ceremonyNumber: 76, ceremonyYear: 2024, ceremonyDate: '2024-09-15', status: 'finalized' },
          { awardBody: 'emmys', ceremonyNumber: 78, ceremonyYear: 2026, ceremonyDate: '2026-09-13', status: 'finalized' },
        ],
        [
          {
            ceremonyYear: 2026, ceremonyNumber: 78, categoryKey: 'best_visual_effects', categoryNameZh: '最佳视觉效果',
            categoryGroup: 'craft', isWinner: true, tmdbId: 66732, mediaType: 'tv', imdbId: null,
            filmTitleZh: '怪奇物语', filmTitleEn: 'Stranger Things', personTmdbId: null, recipientName: 'ILM',
            characterOrNote: null, track: 'drama', network: 'Netflix',
          },
          {
            ceremonyYear: 2026, ceremonyNumber: 78, categoryKey: 'best_costume_design', categoryNameZh: '最佳服装设计',
            categoryGroup: 'craft', isWinner: true, tmdbId: 106379, mediaType: 'tv', imdbId: null,
            filmTitleZh: '辐射', filmTitleEn: 'Fallout', personTmdbId: null, recipientName: 'Dayna Pink',
            characterOrNote: 'The Strip', track: 'drama', network: 'Prime Video',
          },
          {
            ceremonyYear: 2024, ceremonyNumber: 76, categoryKey: 'best_drama_series', categoryNameZh: '剧情类最佳剧集',
            categoryGroup: 'top', isWinner: false, tmdbId: 106379, mediaType: 'tv', imdbId: null,
            filmTitleZh: '辐射', filmTitleEn: 'Fallout', personTmdbId: null, recipientName: null,
            characterOrNote: null, track: 'drama', network: 'Prime Video',
          },
          {
            ceremonyYear: 2026, ceremonyNumber: 78, categoryKey: 'best_drama_directing', categoryNameZh: '剧情类最佳导演',
            categoryGroup: 'acting_directing', isWinner: true, tmdbId: 95480, mediaType: 'tv', imdbId: null,
            filmTitleZh: '流人', filmTitleEn: 'Slow Horses', personTmdbId: null, recipientName: 'Saul Metzstein',
            characterOrNote: null, track: 'drama', network: 'Apple TV+',
          },
          {
            ceremonyYear: 2007, ceremonyNumber: 59, categoryKey: 'best_comedy_series', categoryNameZh: '喜剧类最佳剧集',
            categoryGroup: 'top', isWinner: false, tmdbId: 999001, mediaType: 'tv', imdbId: null,
            filmTitleZh: '实习医生风云', filmTitleEn: 'Scrubs', personTmdbId: null, recipientName: null,
            characterOrNote: null, track: 'comedy', network: 'NBC',
          },
        ],
        { awardBody: 'emmys' }
      );

      const c26Res = await appCtx.app.request('/api/awards/ceremonies/2026?body=emmys');
      assert.equal(c26Res.status, 200);
      const c26 = (await c26Res.json()) as any;
      const st = c26.winningFilms.find((f: any) => f.tmdbId === 66732);
      const fo = c26.winningFilms.find((f: any) => f.tmdbId === 106379);
      const sh = c26.winningFilms.find((f: any) => f.tmdbId === 95480);
      assert.equal(st.seasonNumber, 5);
      assert.equal(st.seasonAirYear, 2025);
      assert.equal(fo.seasonNumber, 2);
      assert.equal(fo.seasonAirYear, 2025);
      assert.equal(sh.seasonNumber, 5);
      assert.equal(sh.seasonAirYear, 2025);

      const foDossierRes = await appCtx.app.request('/api/awards/films/106379?body=emmys&year=2026&mediaType=tv');
      assert.equal(foDossierRes.status, 200);
      const foDossier = (await foDossierRes.json()) as any;
      assert.equal(foDossier.film.seasonNumber, 2);
      assert.equal(foDossier.film.seasonAirYear, 2025);
      assert.deepEqual(
        foDossier.seriesArc.map((a: any) => ({
          y: a.ceremonyYear,
          s: a.seasonNumber,
          sy: a.seasonAirYear,
        })),
        [
          { y: 2024, s: 1, sy: 2024 },
          { y: 2026, s: 2, sy: 2025 },
        ]
      );

      const scRes = await appCtx.app.request('/api/awards/films/999001?body=emmys&year=2007&mediaType=tv');
      assert.equal(scRes.status, 200);
      const scDossier = (await scRes.json()) as any;
      assert.equal(scDossier.film.seasonNumber, null);
      assert.equal(scDossier.film.seasonAirYear, null);
    } finally {
      appCtx?.db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('picks the best Emmy TV TMDB candidate while rejecting future reboots/remakes', () => {
    // 2007 Scrubs must reject the 2026 reboot and pick the 2001 original
    assert.equal(
      pickBestEmmyTvCandidate(
        [
          { id: 999, name: 'Scrubs', first_air_date: '2026-02-25' },
          { id: 4556, name: 'Scrubs', first_air_date: '2001-10-02' },
        ],
        'Scrubs',
        2007
      ),
      4556
    );

    // 2019 The Twilight Zone must prefer the 2019 reboot over the 1959 original
    assert.equal(
      pickBestEmmyTvCandidate(
        [
          { id: 6357, name: 'The Twilight Zone', first_air_date: '1959-10-02' },
          { id: 86423, name: 'The Twilight Zone', first_air_date: '2019-04-01' },
        ],
        'The Twilight Zone',
        2019
      ),
      86423
    );

    // 2003 Lucky with only a 2026 reboot must return null instead of misbinding
    assert.equal(
      pickBestEmmyTvCandidate([{ id: 777, name: 'Lucky', first_air_date: '2026-07-14' }], 'Lucky', 2003),
      null
    );
  });

  it('imports 1996-2026 Golden Globes seed idempotently with historical categories, 2023 splits, oscarOverlap & crossAwards', async () => {
    const ggDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-globes-seed-test-'));
    let appCtx: ReturnType<typeof createCineboxApp> | undefined;
    try {
      appCtx = createCineboxApp({ dataDir: ggDir });
      // Import all 3 archives to verify real cross-award queries
      importAwardSeed(appCtx.db, 'oscars');
      importAwardSeed(appCtx.db, 'emmys');
      const s1 = importAwardSeed(appCtx.db, 'golden_globes');
      assert.equal(s1.ceremoniesUpserted, 57);
      assert.ok(s1.awardsInserted >= 3900, `expected >= 3900 golden_globes rows, got ${s1.awardsInserted}`);

      const count1 = (
        appCtx.db.prepare(`SELECT COUNT(*) AS cnt FROM media_awards WHERE award_body = 'golden_globes'`).get() as {
          cnt: number;
        }
      ).cnt;
      const s2 = importAwardSeed(appCtx.db, 'golden_globes');
      const count2 = (
        appCtx.db.prepare(`SELECT COUNT(*) AS cnt FROM media_awards WHERE award_body = 'golden_globes'`).get() as {
          cnt: number;
        }
      ).cnt;
      assert.equal(s2.awardsInserted, 0);
      assert.equal(count2, count1);

      // Verify idempotent re-import refreshes category_name_zh on conflict (zero legacy shorthand)
      appCtx.db
        .prepare(
          `UPDATE media_awards SET category_name_zh = '旧简称占位'
           WHERE award_body = 'golden_globes' AND category_key = 'best_motion_picture_musical_comedy' AND ceremony_year = 2026`
        )
        .run();
      importAwardSeed(appCtx.db, 'golden_globes');
      const refreshedCat = appCtx.db
        .prepare(
          `SELECT DISTINCT category_name_zh FROM media_awards
           WHERE award_body = 'golden_globes' AND category_key = 'best_motion_picture_musical_comedy' AND ceremony_year = 2026`
        )
        .all() as { category_name_zh: string }[];
      assert.deepEqual(
        refreshedCat.map((r) => r.category_name_zh),
        ['音乐/喜剧类最佳影片']
      );
      const badNameCnt = (
        appCtx.db
          .prepare(`SELECT COUNT(*) AS cnt FROM media_awards WHERE award_body = 'golden_globes' AND category_name_zh LIKE '%音喜%'`)
          .get() as { cnt: number }
      ).cnt;
      assert.equal(badNameCnt, 0);

      // Ceremonies list exposes bestSeries alongside bestPicture
      const listRes = await appCtx.app.request('/api/awards/ceremonies?body=golden_globes');
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as any;
      assert.equal(listJson.ceremonies.length, 57);
      const c2025 = listJson.ceremonies.find((c: any) => c.ceremonyYear === 2025);
      assert.equal(c2025?.ceremonyNumber, 82);
      assert.equal(c2025?.bestPicture?.tmdbId, 549509);
      assert.equal(c2025?.bestSeries?.tmdbId, 126308);

      // Historical category assertions (2006 vs 2007 animated, 2023 split supporting, 2024+ box office & stand-up)
      const d2006 = (await (await appCtx.app.request('/api/awards/ceremonies/2006?body=golden_globes')).json()) as any;
      assert.equal([...d2006.featureWinners, ...d2006.craftWinners].some((c: any) => c.categoryKey === 'best_animated_feature'), false);
      assert.equal(d2006.actingDirectingWinners.some((c: any) => c.categoryKey === 'best_tv_standup_comedy'), false);

      const d2007 = (await (await appCtx.app.request('/api/awards/ceremonies/2007?body=golden_globes')).json()) as any;
      assert.equal(d2007.featureWinners.some((c: any) => c.categoryKey === 'best_animated_feature'), true);

      const d2023 = (await (await appCtx.app.request('/api/awards/ceremonies/2023?body=golden_globes')).json()) as any;
      const supMale23 = d2023.actingDirectingWinners.filter((c: any) => c.categoryKey === 'best_tv_supporting_actor');
      const supFemale23 = d2023.actingDirectingWinners.filter((c: any) => c.categoryKey === 'best_tv_supporting_actress');
      assert.equal(supMale23.length, 2, '2023 80th GG must preserve BOTH TV supporting actor winners');
      assert.equal(supFemale23.length, 2, '2023 80th GG must preserve BOTH TV supporting actress winners');
      assert.equal(d2023.featureWinners.some((c: any) => c.categoryKey === 'cinematic_box_office'), false);

      const d2024 = (await (await appCtx.app.request('/api/awards/ceremonies/2024?body=golden_globes')).json()) as any;
      assert.equal(d2024.featureWinners.some((c: any) => c.categoryKey === 'cinematic_box_office'), true);
      assert.equal(d2024.actingDirectingWinners.some((c: any) => c.categoryKey === 'best_tv_standup_comedy'), true);

      // 2025 (82nd) exposes globeTrackWinners, dualBiggestWinners, networkBreakdown (no 'Max') & oscarOverlap
      const d2025 = (await (await appCtx.app.request('/api/awards/ceremonies/2025?body=golden_globes')).json()) as any;
      assert.ok(d2025.globeTrackWinners?.film_drama);
      assert.ok(d2025.globeTrackWinners?.film_comedy);
      assert.ok(d2025.globeTrackWinners?.tv_drama);
      assert.ok(d2025.globeTrackWinners?.tv_comedy);
      assert.ok(d2025.globeTrackWinners?.tv_limited);
      assert.ok(d2025.dualBiggestWinners?.movie);
      assert.ok(d2025.dualBiggestWinners?.tv);
      assert.ok(Array.isArray(d2025.networkBreakdown) && d2025.networkBreakdown.length >= 3);
      assert.ok(d2025.networkBreakdown.every((n: any) => n.network !== 'Max'));
      assert.ok(d2025.oscarOverlap?.totalOverlapCount >= 3);
      assert.ok(d2025.oscarOverlap.items.some((i: any) => i.tmdbId === 549509));

      // Cross-award bridge in dossier: movie -> same-year Oscars, TV -> Emmys (year-1, year)
      const brutalistDos = (await (
        await appCtx.app.request('/api/awards/films/549509?body=golden_globes&year=2025&mediaType=movie')
      ).json()) as any;
      assert.ok(Array.isArray(brutalistDos.crossAwards) && brutalistDos.crossAwards.length === 1);
      assert.equal(brutalistDos.crossAwards[0].awardBody, 'oscars');
      assert.equal(brutalistDos.crossAwards[0].ceremonyYear, 2025);
      assert.ok(brutalistDos.crossAwards[0].winsCount >= 3);

      const shogunDos = (await (
        await appCtx.app.request('/api/awards/films/126308?body=golden_globes&year=2025&mediaType=tv')
      ).json()) as any;
      assert.ok(Array.isArray(shogunDos.crossAwards) && shogunDos.crossAwards.length === 1);
      assert.equal(shogunDos.crossAwards[0].awardBody, 'emmys');
      assert.equal(shogunDos.crossAwards[0].ceremonyYear, 2024);
      assert.ok(shogunDos.crossAwards[0].winsCount >= 1);

      // Chronicle includes mediaType
      const chron = (await (
        await appCtx.app.request('/api/awards/chronicle?body=golden_globes&category=best_motion_picture_drama')
      ).json()) as any;
      assert.equal(chron.totalCount, 57);
      assert.ok(chron.items.every((i: any) => i.mediaType === 'movie'));

      // Shared awardsShowcase aggregator wired to both /api/discover and /api/home
      const discRes = await appCtx.app.request('/api/discover');
      assert.equal(discRes.status, 200);
      const discData = (await discRes.json()) as any;
      assert.ok(Array.isArray(discData.awardsShowcase));
      assert.deepEqual(
        discData.awardsShowcase.map((e: any) => e.body),
        ['oscars', 'golden_globes', 'emmys']
      );
      for (const entry of discData.awardsShowcase) {
        assert.ok(entry.featuredWinners.length >= 1, `${entry.body} must have featuredWinners`);
        assert.ok(entry.ceremonyRangeLabelZh.includes('届'), `${entry.body} must have valid range label`);
        assert.equal(entry.headlineZh.includes('音喜'), false);
        for (const w of entry.featuredWinners) {
          assert.equal(w.categoryLabelZh.includes('音喜'), false);
        }
      }

      const homeRes = await appCtx.app.request('/api/home');
      assert.equal(homeRes.status, 200);
      const homeData = (await homeRes.json()) as any;
      assert.ok(Array.isArray(homeData.awardsShowcase));
      assert.deepEqual(
        homeData.awardsShowcase.map((e: any) => e.body),
        ['oscars', 'golden_globes', 'emmys']
      );
    } finally {
      appCtx?.db.close();
      fs.rmSync(ggDir, { recursive: true, force: true });
    }
  });

  it('serves Archival Folio collections, single-year collectionYear drill-down, and preserves tie winners across all 3 award bodies', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-awards-folio-test-'));
    let appCtx: ReturnType<typeof createCineboxApp> | undefined;
    try {
      appCtx = createCineboxApp({ dataDir: dir });
      importAwardSeed(appCtx.db, 'oscars');
      importAwardSeed(appCtx.db, 'emmys');
      importAwardSeed(appCtx.db, 'golden_globes');

      // 1. Oscars collections mode (57 years; primary = best_picture, 2 distinct backCovers)
      const oscRes = await appCtx.app.request('/api/awards/chronicle?body=oscars&category=all');
      assert.equal(oscRes.status, 200);
      const osc = (await oscRes.json()) as any;
      assert.equal(osc.mode, 'collections');
      assert.equal(osc.totalCount, 57);
      assert.equal(osc.collections.length, 57);
      assert.equal(osc.items.length, 57);
      const osc2025 = osc.collections.find((c: any) => c.ceremonyYear === 2025);
      assert.ok(osc2025);
      assert.equal(osc2025.primary.categoryKey, 'best_picture');
      assert.equal(osc2025.primary.tmdbId, 1064213); // Anora
      assert.equal(osc2025.backCovers.length, 2);
      assert.ok(osc2025.winningCount + osc2025.nomineeOnlyCount === osc2025.totalWorksCount);
      assert.equal(osc.items.find((i: any) => i.ceremonyYear === 2025)?.tmdbId, osc2025.primary.tmdbId);

      // 2. Emmys collections mode (primary MUST be best_drama_series, backs comedy & limited)
      const emRes = await appCtx.app.request('/api/awards/chronicle?body=emmys&category=all');
      assert.equal(emRes.status, 200);
      const em = (await emRes.json()) as any;
      assert.equal(em.mode, 'collections');
      assert.equal(em.totalCount, 57);
      assert.equal(em.collections.length, 57);
      const em2024 = em.collections.find((c: any) => c.ceremonyYear === 2024);
      assert.ok(em2024);
      assert.equal(em2024.primary.categoryKey, 'best_drama_series');
      assert.equal(em2024.primary.tmdbId, 126308); // Shōgun
      assert.equal(em2024.backCovers.length, 2);
      assert.deepEqual(
        em2024.backCovers.map((b: any) => b.categoryKey),
        ['best_comedy_series', 'best_limited_series']
      );
      assert.equal(em.items.find((i: any) => i.ceremonyYear === 2024)?.tmdbId, 126308);

      // 3. Golden Globes collections mode (cross-medium: drama film, tv drama, musical/comedy film)
      const ggRes = await appCtx.app.request('/api/awards/chronicle?body=golden_globes&category=all');
      assert.equal(ggRes.status, 200);
      const gg = (await ggRes.json()) as any;
      assert.equal(gg.mode, 'collections');
      assert.equal(gg.totalCount, 57);
      const gg2025 = gg.collections.find((c: any) => c.ceremonyYear === 2025);
      assert.ok(gg2025);
      assert.equal(gg2025.primary.categoryKey, 'best_motion_picture_drama');
      assert.equal(gg2025.primary.mediaType, 'movie');
      assert.equal(gg2025.backCovers.length, 2);
      assert.deepEqual(
        gg2025.backCovers.map((b: any) => b.categoryKey),
        ['best_tv_drama', 'best_motion_picture_musical_comedy']
      );
      assert.equal(gg2025.backCovers[0].mediaType, 'tv');
      assert.equal(gg2025.backCovers[1].mediaType, 'movie');

      // 4. Single-year collectionYear drill-down + adjacentYears + edge years (1970 / 2026)
      const dRes = await appCtx.app.request('/api/awards/chronicle?body=golden_globes&collectionYear=2025');
      assert.equal(dRes.status, 200);
      const det = (await dRes.json()) as any;
      assert.equal(det.mode, 'collection_detail');
      assert.ok(det.collectionDetail);
      assert.equal(det.collectionDetail.ceremonyYear, 2025);
      assert.equal(det.collectionDetail.ceremonyNumber, 82);
      assert.deepEqual(det.collectionDetail.adjacentYears, { prev: 2024, next: 2026 });
      assert.ok(det.collectionDetail.totalWorksCount >= 30);
      assert.equal(
        det.collectionDetail.winningCount + det.collectionDetail.nomineeOnlyCount,
        det.collectionDetail.totalWorksCount
      );
      assert.ok(det.collectionDetail.items.some((i: any) => i.mediaTypes.includes('movie')));
      assert.ok(det.collectionDetail.items.some((i: any) => i.mediaTypes.includes('tv')));
      assert.ok(det.collectionDetail.items.some((i: any) => i.isTopWinner));
      assert.ok(det.collectionDetail.items.some((i: any) => i.winsCount === 0));

      const edge1970 = (await (
        await appCtx.app.request('/api/awards/chronicle?body=oscars&collectionYear=1970')
      ).json()) as any;
      assert.deepEqual(edge1970.collectionDetail.adjacentYears, { prev: null, next: 1971 });

      const edge2026 = (await (
        await appCtx.app.request('/api/awards/chronicle?body=oscars&collectionYear=2026')
      ).json()) as any;
      assert.deepEqual(edge2026.collectionDetail.adjacentYears, { prev: 2025, next: null });

      const missingRes = await appCtx.app.request('/api/awards/chronicle?body=oscars&collectionYear=1920');
      assert.equal(missingRes.status, 404);

      // 5. Tie-winner preservation in specific category view (synthetic 2023 split TV supporting actor across 2 shows)
      const catRes = await appCtx.app.request(
        '/api/awards/chronicle?body=golden_globes&category=best_tv_supporting_actor'
      );
      assert.equal(catRes.status, 200);
      const catData = (await catRes.json()) as any;
      assert.equal(catData.mode, 'category');
      const winners2023 = catData.items.filter((i: any) => i.ceremonyYear === 2023);
      assert.equal(winners2023.length, 2, 'specific category chronicle must preserve BOTH 2023 tie/split winners');

      // 6. Decade filter scopes collections cleanly (including 1970s)
      const decRes = await appCtx.app.request('/api/awards/chronicle?body=oscars&category=all&decade=2020s');
      assert.equal(decRes.status, 200);
      const dec = (await decRes.json()) as any;
      assert.equal(dec.mode, 'collections');
      assert.ok(dec.collections.length >= 7 && dec.collections.every((c: any) => c.ceremonyYear >= 2020));

      const dec70 = (await (
        await appCtx.app.request('/api/awards/chronicle?body=oscars&category=all&decade=1970s')
      ).json()) as any;
      assert.equal(dec70.collections.length, 10);
      assert.ok(dec70.collections.every((c: any) => c.ceremonyYear >= 1970 && c.ceremonyYear <= 1979));

      // 7. Robert De Niro 1975/1981 Oscar wins & needsAwardSeedImport upgrade detection
      const dnRes = appCtx.db
        .prepare(
          `SELECT ceremony_year, category_key, is_winner, tmdb_id
           FROM media_awards
           WHERE award_body = 'oscars' AND person_tmdb_id = 380 AND is_winner = 1
           ORDER BY ceremony_year ASC`
        )
        .all() as { ceremony_year: number; category_key: string; is_winner: number; tmdb_id: number }[];
      assert.ok(dnRes.some((r) => r.ceremony_year === 1975 && r.category_key === 'best_supporting_actor' && r.tmdb_id === 240));
      assert.ok(dnRes.some((r) => r.ceremony_year === 1981 && r.category_key === 'best_actor' && r.tmdb_id === 1578));

      assert.equal(getAwardSeedMinYear('oscars'), 1970);
      assert.equal(needsAwardSeedImport(appCtx.db, 'oscars'), false);
      appCtx.db.prepare(`DELETE FROM award_ceremonies WHERE award_body = 'oscars' AND ceremony_year < 1996`).run();
      assert.equal(needsAwardSeedImport(appCtx.db, 'oscars'), true);
    } finally {
      appCtx?.db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
