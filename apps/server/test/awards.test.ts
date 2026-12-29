import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCineboxApp } from '../src/app.js';
import { buildAwardDedupeKey, importOscarsSeed, upsertCeremonyAndAwards } from '../src/services/awards-seed.js';
import { getTodayUtc } from '../src/services/quota.js';

describe('Oscars 30-Year Archive & Sync Integration', () => {
  let tmpDir: string;
  let ctx: ReturnType<typeof createCineboxApp>;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinebox-awards-test-'));
    ctx = createCineboxApp({ dataDir: tmpDir });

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
    const anora = ctx.db.prepare(`SELECT id FROM media_items WHERE tmdb_id = 1064213`).get() as { id: number };
    ctx.db.prepare(`INSERT INTO user_states (media_id, status) VALUES (?, 'watched')`).run(anora.id);
  });

  after(() => {
    ctx.db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('imports 1996-2026 seed idempotently and defeats SQLite NULL != NULL duplicates', async () => {
    const res1 = await ctx.app.request('/api/admin/awards/seed', { method: 'POST' });
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as any;
    assert.equal(body1.ok, true);
    assert.equal(body1.ceremoniesUpserted, 31);
    assert.ok(body1.awardsInserted >= 2500);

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
    assert.equal(listData.ceremonies.length, 31);
    assert.equal(listData.ceremonies[0].ceremonyYear, 2026);
    assert.equal(listData.ceremonies[listData.ceremonies.length - 1].ceremonyYear, 1996);

    // 2. Single ceremony detail (2025 / 97th)
    const r2025 = await ctx.app.request('/api/awards/ceremonies/2025?body=oscars');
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
    const rAll = await ctx.app.request('/api/awards/chronicle?body=oscars&category=all');
    assert.equal(rAll.status, 200);
    const cAll = (await rAll.json()) as any;
    assert.equal(cAll.totalCount, 31);
    assert.ok(cAll.watchedCount >= 1);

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
    const curateRes = await ctx.app.request('/api/admin/awards/curate', { method: 'POST' });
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
    } finally {
      writer?.db.close();
      reader?.db.close();
      fs.rmSync(roDir, { recursive: true, force: true });
    }
  });
});
